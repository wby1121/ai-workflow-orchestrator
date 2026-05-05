import {
  Injectable,
  Logger,
  Inject,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue, JobsOptions } from 'bullmq';

export const AI_TASK_QUEUE = 'ai-task-queue';

export interface AiTaskJobData {
  /** The NodeExecution ID this job corresponds to. */
  nodeExecutionId: string;
  /** The parent WorkflowExecution ID. */
  executionId: string;
  /** The node key (e.g. "image-gen-1"). */
  nodeKey: string;
  /** The node type (e.g. "image_gen", "video_gen"). */
  nodeType: string;
  /** Pre-resolved input parameters snapshot. */
  resolvedInputs: Record<string, unknown>;
  /** The model ID to use for generation. */
  modelId: string;
}

export interface AiTaskJobResult {
  nodeExecutionId: string;
  success: boolean;
  skipped?: boolean;
  output?: Record<string, unknown>;
  score?: Record<string, unknown> | null;
  cost?: number;
  cacheHit?: boolean;
  durationMs?: number;
  error?: string;
  retryable?: boolean;
}

/**
 * BullMQ queue service for dispatching AI generation tasks.
 *
 * Each node execution is enqueued as a job with a deterministic jobId
 * (`node-{nodeExecutionId}`) for idempotency -- if the same job is
 * added more than once, BullMQ deduplicates it.
 *
 * Concurrency is managed by the Worker concurrency setting (3 by default).
 * Retries use exponential backoff (2s, 4s, 8s) for up to 3 attempts.
 */
@Injectable()
export class AiTaskQueueService {
  private readonly logger = new Logger(AiTaskQueueService.name);

  constructor(
    @InjectQueue(AI_TASK_QUEUE) private readonly queue: Queue,
  ) {}

  /**
   * Add an AI task job to the BullMQ queue.
   *
   * Uses `node-{nodeExecutionId}` as the job ID so that BullMQ auto-deduplicates
   * duplicate enqueue calls for the same node execution.
   *
   * @param data - The job data containing execution context and resolved inputs.
   * @returns The BullMQ job ID string.
   */
  async addJob(data: AiTaskJobData): Promise<string> {
    const jobId = `node-${data.nodeExecutionId}`;

    this.logger.debug(
      `Adding job ${jobId} to queue ${AI_TASK_QUEUE} (node=${data.nodeKey}, type=${data.nodeType})`,
    );

    const opts: JobsOptions = {
      jobId,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000, // 2s initial delay, then 4s, then 8s
      },
      removeOnComplete: {
        age: 24 * 3600, // 24 hours in seconds
        count: 1000,    // keep at most 1000 completed jobs
      },
      removeOnFail: {
        age: 7 * 24 * 3600, // 7 days in seconds
        count: 5000,         // keep at most 5000 failed jobs
      },
      priority: data.nodeType === 'video_gen' ? 5 : 10, // video jobs slightly higher priority
    };

    const job = await this.queue.add(AI_TASK_QUEUE, data as unknown as Record<string, unknown>, opts);

    this.logger.log(
      `Job ${job.id} enqueued for node ${data.nodeKey} [${data.nodeExecutionId}]`,
    );

    return job.id ?? jobId;
  }

  /**
   * Cancel a job that has not yet been consumed by a worker.
   *
   * If the job is already being processed, cancellation depends on
   * BullMQ's worker token mechanism -- it may not stop an actively
   * running job, but will prevent retries.
   *
   * @param nodeExecutionId - The NodeExecution ID to cancel.
   */
  async cancelJob(nodeExecutionId: string): Promise<void> {
    const jobId = `node-${nodeExecutionId}`;

    this.logger.debug(`Cancelling job ${jobId}`);

    // Get the job from the queue
    const job = await this.queue.getJob(jobId);

    if (!job) {
      this.logger.warn(`Job ${jobId} not found in queue — may already be processing or completed`);
      return;
    }

    // Attempt to remove from the queue (works if job is waiting or delayed)
    await job.remove();
    this.logger.log(`Job ${jobId} removed from queue`);
  }

  /**
   * Get the current status and progress of a job.
   *
   * @param nodeExecutionId - The NodeExecution ID to check.
   * @returns An object with the job state, progress, and timestamps, or null if not found.
   */
  async getJobStatus(nodeExecutionId: string): Promise<{
    id: string;
    state: string;
    progress: number | object;
    attemptsMade: number;
    timestamp: number;
    finishedOn?: number;
    processedOn?: number;
    failedReason?: string;
  } | null> {
    const jobId = `node-${nodeExecutionId}`;
    const job = await this.queue.getJob(jobId);

    if (!job) {
      return null;
    }

    const state = await job.getState();

    return {
      id: job.id!,
      state,
      progress: job.progress as any,
      attemptsMade: job.attemptsMade,
      timestamp: job.timestamp,
      finishedOn: job.finishedOn ?? undefined,
      processedOn: job.processedOn ?? undefined,
      failedReason: job.failedReason ?? undefined,
    };
  }

  /**
   * Pause the queue to stop processing new jobs.
   * Useful during maintenance or graceful shutdown.
   */
  async pauseQueue(): Promise<void> {
    await this.queue.pause();
    this.logger.log(`Queue ${AI_TASK_QUEUE} paused`);
  }

  /**
   * Resume the queue after a pause.
   */
  async resumeQueue(): Promise<void> {
    await this.queue.resume();
    this.logger.log(`Queue ${AI_TASK_QUEUE} resumed`);
  }

  /**
   * Get current queue metrics (waiting, active, completed, failed counts).
   */
  async getQueueMetrics(): Promise<{
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
    paused: boolean;
  }> {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      this.queue.getWaitingCount(),
      this.queue.getActiveCount(),
      this.queue.getCompletedCount(),
      this.queue.getFailedCount(),
      this.queue.getDelayedCount(),
    ]);

    const isPaused = await this.queue.isPaused();

    return {
      waiting,
      active,
      completed,
      failed,
      delayed,
      paused: isPaused,
    };
  }
}
