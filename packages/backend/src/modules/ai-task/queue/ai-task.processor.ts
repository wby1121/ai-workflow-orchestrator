import {
  Processor,
  WorkerHost,
  OnWorkerEvent,
} from '@nestjs/bullmq';
import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from '../../../prisma/prisma.service';
import { NodeExecutorService } from '../../workflow/engine/node-executor.service';
import { WorkflowOrchestratorService } from '../../workflow/engine/workflow-orchestrator.service';
import { EventDeduplicatorService } from '../../websocket/event-deduplicator.service';
import { AiTaskService } from '../ai-task.service';
import { AI_TASK_QUEUE } from './ai-task-queue.service';

/**
 * BullMQ Worker processor for AI generation tasks.
 *
 * Processes jobs from the `ai-task-queue` with a concurrency of 3.
 * Lifecycle:
 *   1. Optimistic lock: atomically transition NodeExecution from 'queued' to 'running'.
 *   2. Create AiTask record for audit trail.
 *   3. Delegate actual generation to NodeExecutorService.executeWithResolvedInputs().
 *   4. On success: update AiTask/BullMQ state, call orchestrator.onNodeCompleted().
 *   5. On failure: update AiTask, call orchestrator.onNodeFailed(), throw for BullMQ retry.
 */
@Processor(AI_TASK_QUEUE, { concurrency: 3 })
@Injectable()
export class AiTaskProcessor extends WorkerHost {
  private readonly logger = new Logger(AiTaskProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly nodeExecutor: NodeExecutorService,
    @Inject(forwardRef(() => WorkflowOrchestratorService))
    private readonly orchestrator: WorkflowOrchestratorService,
    private readonly deduplicator: EventDeduplicatorService,
    private readonly aiTaskService: AiTaskService,
  ) {
    super();
  }

  /**
   * Main job processing method.
   *
   * BullMQ calls this for each job it receives. The method:
   *   1. Optimistically locks the NodeExecution (queued -> running).
   *   2. Creates an AiTask record (pre-snapshot, status=running).
   *   3. Delegates to NodeExecutorService.executeWithResolvedInputs().
   *   4. Handles success (completed / orchestrator callback).
   *   5. Handles failure (retryable errors -> throw for BullMQ retry).
   *
   * @param job - The BullMQ job containing AiTaskJobData.
   * @returns The job result with execution metadata.
   */
  async process(job: Job): Promise<any> {
    const {
      nodeExecutionId,
      executionId,
      nodeKey,
      nodeType,
      resolvedInputs,
      modelId,
    } = job.data as {
      nodeExecutionId: string;
      executionId: string;
      nodeKey: string;
      nodeType: string;
      resolvedInputs: Record<string, unknown>;
      modelId: string;
    };

    this.logger.log(
      `Processing job for node ${nodeKey} [${nodeExecutionId}] (attempt ${job.attemptsMade + 1}/${job.opts.attempts ?? 3})`,
    );

    // ─── Step 1: Optimistic lock ──────────────────────────────
    // Atomically transition from 'queued' to 'running'.
    // If the update count is 0, another worker already took this job.
    const locked = await this.prisma.nodeExecution.updateMany({
      where: {
        id: nodeExecutionId,
        status: 'queued',
      },
      data: {
        status: 'running',
        startedAt: new Date(),
      },
    });

    if (locked.count === 0) {
      this.logger.warn(
        `NodeExecution ${nodeExecutionId} already taken by another worker — skipping`,
      );
      return { skipped: true, nodeExecutionId };
    }

    // ─── Step 2: Create AiTask record (running state) ─────────
    let aiTask: { id: string } | null = null;
    try {
      aiTask = await this.createAiTaskRecord(
        nodeExecutionId,
        executionId,
        nodeKey,
        nodeType,
        resolvedInputs,
        modelId,
      );
    } catch (taskCreateError) {
      // Non-fatal — log but continue. The core execution is more important.
      this.logger.warn(
        `Failed to create AiTask record (non-fatal): ${
          taskCreateError instanceof Error ? taskCreateError.message : String(taskCreateError)
        }`,
      );
    }

    // ─── Step 3: Execute the generation ───────────────────────
    const startTime = Date.now();

    try {
      // Delegate to NodeExecutorService which handles:
      //   - Cache check (executionKey lookup)
      //   - Mock provider generation (or real provider in production)
      //   - Saving output to Asset table
      //   - Writing to NodeCache
      const result = await this.nodeExecutor.executeWithResolvedInputs(
        nodeExecutionId,
        resolvedInputs,
      );

      const durationMs = Date.now() - startTime;

      // ─── Step 4a: Update AiTask to completed ────────────────
      if (aiTask) {
        try {
          await this.aiTaskService.updateStatus(aiTask.id, 'completed', {
            responseSummary: result.output as any,
            resultAssetIds: result.assetIds ?? [],
            costUsd: result.cost,
            durationMs,
          });
        } catch (updateError) {
          this.logger.warn(
            `Failed to update AiTask status to completed: ${
              updateError instanceof Error ? updateError.message : String(updateError)
            }`,
          );
        }
      }

      // ─── Step 4b: Call orchestrator callback ────────────────
      // Use deduplicator to avoid double-triggering
      if (this.deduplicator.shouldProcess(nodeExecutionId, 'completed', job.attemptsMade + 1)) {
        await this.orchestrator.onNodeCompleted(
          executionId,
          nodeKey,
          nodeExecutionId,
          result.output,
          result.score,
          result.cost,
          result.cacheHit ?? false,
        );
      }

      this.logger.log(
        `Node ${nodeKey} [${nodeExecutionId}] completed in ${durationMs}ms (cost=${result.cost}, cacheHit=${result.cacheHit ?? false})`,
      );

      return {
        nodeExecutionId,
        success: true,
        output: result.output,
        score: result.score,
        cost: result.cost,
        cacheHit: result.cacheHit ?? false,
        durationMs,
      };
    } catch (error) {
      const durationMs = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isRetryable = this.isRetryableError(error);

      this.logger.error(
        `Node ${nodeKey} [${nodeExecutionId}] failed (retryable=${isRetryable}): ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );

      // ─── Step 5a: Update AiTask to failed ───────────────────
      if (aiTask) {
        try {
          await this.aiTaskService.updateStatus(aiTask.id, 'failed', {
            durationMs,
            responseSummary: { error: errorMessage } as any,
          });

          // Create retry log entry
          await this.aiTaskService.createRetry({
            aiTaskId: aiTask.id,
            attempt: job.attemptsMade + 1,
            errorMessage,
            costUsd: 0,
            durationMs,
            isBest: false,
          });
        } catch (retryLogError) {
          this.logger.warn(
            `Failed to update AiTask retry log: ${
              retryLogError instanceof Error ? retryLogError.message : String(retryLogError)
            }`,
          );
        }
      }

      // ─── Step 5b: Call orchestrator failure callback ────────
      // If retryable and attempts remain, throw to trigger BullMQ retry
      // This happens BEFORE calling orchestrator.onNodeFailed, because
      // BullMQ owns the retry logic — the orchestrator is only notified
      // once all BullMQ retries are exhausted.
      if (isRetryable && job.attemptsMade < (job.opts.attempts ?? 3) - 1) {
        this.logger.debug(
          `Throwing error for BullMQ retry (attempt ${job.attemptsMade + 1})`,
        );
        throw error;
      }

      // BullMQ handles its own retries (above, via throw). When we reach here,
      // all BullMQ retries are exhausted. We still pass isRetryable=true if the
      // error *would* be retryable, so the orchestrator can decide whether to
      // fail the whole workflow or continue (e.g. skip the node).
      try {
        if (this.deduplicator.shouldProcess(nodeExecutionId, 'failed', job.attemptsMade + 1)) {
          await this.orchestrator.onNodeFailed(
            executionId,
            nodeKey,
            nodeExecutionId,
            errorMessage,
            isRetryable, // Pass original retryability so orchestrator can decide
          );
        }
      } catch (callbackError) {
        this.logger.error(
          `Error in orchestrator.onNodeFailed: ${
            callbackError instanceof Error ? callbackError.message : String(callbackError)
          }`,
        );
      }

      // Return the error result (BullMQ will mark the job as failed)
      return {
        nodeExecutionId,
        success: false,
        error: errorMessage,
        retryable: isRetryable,
        durationMs,
      };
    }
  }

  /**
   * Create an AiTask record in the database before execution begins.
   * This gives us a full audit trail even for failed/incomplete tasks.
   */
  private async createAiTaskRecord(
    nodeExecutionId: string,
    executionId: string,
    nodeKey: string,
    nodeType: string,
    resolvedInputs: Record<string, unknown>,
    modelId: string,
  ): Promise<{ id: string }> {
    // Get the NodeExecution for projectId context
    const nodeExec = await this.prisma.nodeExecution.findUnique({
      where: { id: nodeExecutionId },
      select: {
        execution: {
          select: {
            workflow: {
              select: { projectId: true },
            },
          },
        },
      },
    });

    const projectId = nodeExec?.execution?.workflow?.projectId;

    const taskType = this.inferTaskType(nodeType, nodeKey);

    return this.prisma.aiTask.create({
      data: {
        nodeExecutionId,
        projectId: projectId ?? 'unknown',
        taskType,
        modelId,
        modelVersion: '1.0',
        provider: 'mock',
        status: 'running',
        requestEndpoint: `/${taskType}`,
        requestSummary: resolvedInputs as any,
        startedAt: new Date(),
        attempt: 1,
        storageTier: 'hot',
        hotUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    });
  }

  /**
   * Infer the AiTask taskType from the node type and key.
   */
  private inferTaskType(nodeType: string, nodeKey: string): string {
    if (nodeType === 'image_gen' || nodeKey.includes('image') || nodeKey.includes('img')) {
      return 'image_gen';
    }
    if (nodeType === 'video_gen' || nodeKey.includes('video')) {
      return 'video_gen';
    }
    return 'llm_parse';
  }

  /**
   * Determine if an error is retryable.
   * Transient/network errors are retryable; validation/authorization errors are not.
   */
  private isRetryableError(error: unknown): boolean {
    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      if (
        message.includes('timeout') ||
        message.includes('network') ||
        message.includes('rate limit') ||
        message.includes('too many requests') ||
        message.includes('service unavailable') ||
        message.includes('internal server error') ||
        message.includes('econnrefused') ||
        message.includes('econnreset') ||
        message.includes('etimedout') ||
        /\b5\d{2}\b/.test(message) // HTTP 5xx status codes (500-599)
      ) {
        return true;
      }
    }
    return false;
  }

  // ─── Worker Event Handlers ──────────────────────────────────

  @OnWorkerEvent('completed')
  onCompleted(job: Job): void {
    this.logger.log(
      `Worker completed job ${job.id} (node=${job.data?.nodeKey ?? 'unknown'})`,
    );
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    this.logger.error(
      `Worker failed job ${job.id} (node=${job.data?.nodeKey ?? 'unknown'}): ${error.message}`,
      error.stack,
    );
  }

  @OnWorkerEvent('active')
  onActive(job: Job): void {
    this.logger.debug(
      `Worker started processing job ${job.id} (node=${job.data?.nodeKey ?? 'unknown'})`,
    );
  }

  @OnWorkerEvent('stalled')
  onStalled(job: Job): void {
    this.logger.warn(
      `Worker detected stalled job ${job.id} (node=${job.data?.nodeKey ?? 'unknown'}) — will be retried`,
    );
  }

  @OnWorkerEvent('progress')
  onProgress(job: Job, progress: number | object): void {
    this.logger.debug(
      `Job ${job.id} progress: ${JSON.stringify(progress)}`,
    );
  }
}
