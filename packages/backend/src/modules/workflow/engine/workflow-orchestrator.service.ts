import {
  Injectable,
  Logger,
  NotFoundException,
  Inject,
  forwardRef,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NodeExecutorService } from './node-executor.service';
import { StateMachineService, NodeState } from './state-machine.service';
import { AiTaskQueueService } from '../../ai-task/queue/ai-task-queue.service';
import { topologicalSort } from '../../../../../shared/src/utils/dag';
import type { WorkflowNode, WorkflowEdge } from '../../../../../shared/src/types/workflow';

/**
 * Core workflow execution orchestrator.
 *
 * This service is **stateless** and **DB-driven**: it does not hold any
 * in-memory execution state. All state (node statuses, execution records,
 * input snapshots) is persisted in the database. This allows the
 * orchestrator to survive server restarts and enables horizontal scaling
 * with multiple workers.
 *
 * Lifecycle:
 *   execute()
 *     -> topologicalSort() to determine execution layers
 *     -> Create WorkflowExecution + NodeExecution records
 *     -> enqueueRunnableNodes() for each layer
 *     -> NodeExecutorService.execute() per node
 *     -> onNodeCompleted() / onNodeFailed() callbacks
 *     -> checkWorkflowCompletion()
 */
@Injectable()
export class WorkflowOrchestratorService {
  private readonly logger = new Logger(WorkflowOrchestratorService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => NodeExecutorService))
    private readonly nodeExecutor: NodeExecutorService,
    private readonly stateMachine: StateMachineService,
    @Optional() @Inject(forwardRef(() => AiTaskQueueService))
    private readonly aiTaskQueue?: AiTaskQueueService,
  ) {}

  /**
   * Main entry point: execute a workflow from its definition.
   *
   * 1. Load the workflow with its nodes and edges.
   * 2. Topologically sort the DAG to determine execution layers.
   * 3. Create a WorkflowExecution record (status=running).
   * 4. Create NodeExecution records for every node (status=pending).
   * 5. Store layersSnapshot + totalLayers on the execution.
   * 6. Call enqueueRunnableNodes() for root nodes (layer 0).
   * 7. Return executionId.
   *
   * @param workflowId - The workflow to execute.
   * @param userId - Optional user ID triggering the execution.
   * @returns Object containing the execution ID.
   */
  async execute(
    workflowId: string,
    userId?: string,
  ): Promise<{ executionId: string }> {
    this.logger.log(`Starting execution for workflow ${workflowId}`);

    // 1. Load workflow with nodes and edges
    const workflow = await this.prisma.workflow.findUnique({
      where: { id: workflowId },
      include: {
        nodes: { orderBy: { createdAt: 'asc' } },
        edges: { orderBy: { createdAt: 'asc' } },
        versions: {
          orderBy: { version: 'desc' },
          take: 1,
        },
      },
    });

    if (!workflow) {
      throw new NotFoundException(`Workflow "${workflowId}" not found`);
    }

    // Convert Prisma nodes/edges to the shared DAG format
    const dagNodes: WorkflowNode[] = workflow.nodes.map((n) => ({
      id: n.id,
      type: n.type as any,
      label: n.label,
      position: { x: n.positionX, y: n.positionY },
      inputs: (n.inputPorts as any[]) ?? [],
      outputs: (n.outputPorts as any[]) ?? [],
      params: (n.params as Record<string, unknown>) ?? {},
    }));

    const dagEdges: WorkflowEdge[] = workflow.edges.map((e) => ({
      id: e.id,
      sourceId: e.sourceNodeId,
      sourcePort: e.sourcePortId,
      targetId: e.targetNodeId,
      targetPort: e.targetPortId,
    }));

    // 2. Topological sort
    this.logger.debug(
      `Topological sorting ${dagNodes.length} nodes with ${dagEdges.length} edges`,
    );

    let layers: Array<{ level: number; nodeIds: string[] }>;
    try {
      layers = topologicalSort(dagNodes, dagEdges);
    } catch (error) {
      this.logger.error(
        `Workflow ${workflowId} contains a cycle: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }

    this.logger.debug(
      `Topological sort produced ${layers.length} layers: ${layers.map((l) => `L${l.level}[${l.nodeIds.join(',')}]`).join(' | ')}`,
    );

    // 3. Create WorkflowExecution record
    const execution = await this.prisma.workflowExecution.create({
      data: {
        workflowId,
        workflowVersionId: workflow.versions[0]?.id ?? null,
        status: 'running',
        triggeredBy: userId ?? null,
        triggerType: userId ? 'manual' : 'api',
        totalLayers: layers.length,
        layersSnapshot: layers as any,
        startedAt: new Date(),
      },
    });

    const executionId = execution.id;

    // 4. Create NodeExecution records for each node
    const nodeExecutions: Array<{
      id: string;
      nodeId: string;
      nodeKey: string;
      layerIndex: number | null;
    }> = [];

    for (const layer of layers) {
      for (const nodeId of layer.nodeIds) {
        const workflowNode = workflow.nodes.find((n) => n.id === nodeId);
        if (!workflowNode) {
          this.logger.warn(`Node ${nodeId} from DAG not found in workflow, skipping`);
          continue;
        }

        const idempotencyKey = this.generateIdempotencyKey(
          executionId,
          nodeId,
          1,
        );

        const nodeExec = await this.prisma.nodeExecution.create({
          data: {
            executionId,
            nodeId: workflowNode.id,
            nodeKey: workflowNode.nodeKey,
            nodeType: workflowNode.type,
            status: 'pending',
            attempt: 1,
            layerIndex: layer.level,
            inputParams: (workflowNode.params ?? {}) as any,
            idempotencyKey,
          },
        });

        nodeExecutions.push({
          id: nodeExec.id,
          nodeId: nodeExec.nodeId,
          nodeKey: nodeExec.nodeKey,
          layerIndex: nodeExec.layerIndex,
        });
      }
    }

    this.logger.log(
      `Created ${nodeExecutions.length} NodeExecutions for execution ${executionId}`,
    );

    // 5. Enqueue runnable nodes (layer 0 — root nodes)
    const enqueuedCount = await this.enqueueRunnableNodes(executionId);

    this.logger.log(
      `Execution ${executionId} started: ${enqueuedCount} nodes enqueued`,
    );

    return { executionId };
  }

  /**
   * DB-driven: find all pending nodes whose upstream dependencies are
   * completed and execute them.
   *
   * This is the core scheduling loop. It:
   * 1. Finds all pending NodeExecutions for the execution.
   * 2. For each, checks if all upstream nodes are completed.
   * 3. If yes, atomically transitions pending -> running (optimistic lock).
   * 4. Freezes the input snapshot (resolveAndFreeze).
   * 5. Dispatches to NodeExecutorService.execute().
   * 6. After dispatching, checks if the entire workflow is done.
   *
   * @param executionId - The workflow execution ID.
   * @returns The number of nodes that were enqueued.
   */
  async enqueueRunnableNodes(executionId: string): Promise<number> {
    this.logger.debug(`Enqueuing runnable nodes for execution ${executionId}`);

    // 1. Find all pending node executions, sorted by layer
    const pendingNodes = await this.prisma.nodeExecution.findMany({
      where: {
        executionId,
        status: 'pending',
      },
      orderBy: { layerIndex: 'asc' },
      include: {
        node: {
          select: {
            id: true,
            nodeKey: true,
            type: true,
            label: true,
            params: true,
            inputPorts: true,
            outputPorts: true,
          },
        },
      },
    });

    if (pendingNodes.length === 0) {
      this.logger.debug(`No pending nodes found for execution ${executionId}`);
      return 0;
    }

    // 2. Load workflow edges for upstream check
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id: executionId },
      select: {
        workflowId: true,
        workflow: {
          select: {
            id: true,
            nodes: true,
            edges: true,
          },
        },
      },
    });

    if (!execution) {
      this.logger.warn(`Execution ${executionId} not found`);
      return 0;
    }

    const workflow = execution.workflow;
    const enqueuedNodes: Array<{ nodeExecution: any; workflow: any }> = [];

    // 3. Check each pending node's upstream dependencies
    for (const nodeExec of pendingNodes) {
      const upstreamCompleted = await this.checkUpstreamCompleted(
        executionId,
        nodeExec,
      );

      if (upstreamCompleted) {
        // 4. Atomically transition pending -> running
        const transitioned = await this.stateMachine.transition(
          nodeExec.id,
          'pending' as NodeState,
          'queued' as NodeState,
          this.prisma,
        );

        if (transitioned) {
          // Record the queue time
          await this.prisma.nodeExecution.update({
            where: { id: nodeExec.id },
            data: { queuedAt: new Date() },
          });

          enqueuedNodes.push({
            nodeExecution: nodeExec,
            workflow: workflow as any,
          });
        } else {
          this.logger.warn(
            `Failed to transition node ${nodeExec.nodeKey} (${nodeExec.id}) from pending to queued — likely already taken by another worker`,
          );
        }
      }
    }

    if (enqueuedNodes.length === 0) {
      return 0;
    }

    this.logger.log(
      `Enqueued ${enqueuedNodes.length} nodes for execution ${executionId}`,
    );

    // 5. Resolve input snapshots and dispatch each enqueued node to BullMQ
    //    Each job is dispatched asynchronously via AiTaskQueueService.
    //    Note: we leave the node in 'queued' state — the AiTaskProcessor
    //    will transition it to 'running' when it picks up the job.
    for (const { nodeExecution } of enqueuedNodes) {
      // Node is already in 'queued' state from step 4 above
      // Do NOT transition to 'running' — the processor handles that

      try {
        // Resolve and freeze input snapshot
        const resolvedInputs = await this.nodeExecutor.resolveAndFreeze(
          nodeExecution,
          workflow,
        );

        // Save resolved inputs snapshot
        await this.prisma.nodeExecution.update({
          where: { id: nodeExecution.id },
          data: {
            resolvedInputsSnapshot: resolvedInputs as any,
          },
        });

        // Determine model ID
        const modelId = (resolvedInputs.modelId ??
          (resolvedInputs.model as string) ??
          'default') as string;

        if (this.aiTaskQueue) {
          // Enqueue to BullMQ (async execution via Redis-backed queue)
          await this.aiTaskQueue.addJob({
            nodeExecutionId: nodeExecution.id,
            executionId,
            nodeKey: nodeExecution.nodeKey,
            nodeType: nodeExecution.nodeType,
            resolvedInputs,
            modelId,
          });
          this.logger.debug(
            `Dispatched node ${nodeExecution.nodeKey} to BullMQ queue [${nodeExecution.id}]`,
          );
        } else {
          // Fallback: execute synchronously (no Redis/BullMQ available)
          // Transition queued -> running first
          const started = await this.stateMachine.transition(
            nodeExecution.id,
            'queued' as NodeState,
            'running' as NodeState,
            this.prisma,
          );
          if (!started) {
            this.logger.warn(
              `Failed to transition ${nodeExecution.nodeKey} queued->running — skipping sync execution`,
            );
            continue;
          }
          // Execute node and let it drive completion/failure callbacks
          await this.nodeExecutor.execute(nodeExecution, workflow);
        }
      } catch (dispatchError) {
        this.logger.error(
          `Failed to dispatch node ${nodeExecution.nodeKey} to BullMQ: ${
            dispatchError instanceof Error ? dispatchError.message : String(dispatchError)
          }`,
        );

        // Transition to failed — the processor won't pick up a job
        // that was never added to the queue
        await this.stateMachine.transition(
          nodeExecution.id,
          'queued' as NodeState,
          'failed' as NodeState,
          this.prisma,
        );

        await this.prisma.nodeExecution.update({
          where: { id: nodeExecution.id },
          data: {
            errorMessage: dispatchError instanceof Error ? dispatchError.message : String(dispatchError),
            errorRetryable: true,
          },
        });
      }
    }

    return enqueuedNodes.length;
  }

  /**
   * Checks if all upstream (dependency) nodes of a given node execution
   * have reached a terminal state (completed, skipped, or cancelled).
   *
   * @param executionId - The workflow execution ID.
   * @param nodeExec - The NodeExecution record (must have nodeId).
   * @returns True if all upstream nodes are in a terminal state.
   */
  private async checkUpstreamCompleted(
    executionId: string,
    nodeExec: any,
  ): Promise<boolean> {
    try {
      // Find all edges where this node is the target
      const upstreamEdges = await this.prisma.workflowEdge.findMany({
        where: { targetNodeId: nodeExec.nodeId },
        select: { sourceNodeId: true },
      });

      if (upstreamEdges.length === 0) {
        // No upstream dependencies — this is a root node
        return true;
      }

      const sourceNodeIds = upstreamEdges.map((e) => e.sourceNodeId);

      // Find the NodeExecutions for upstream nodes in this execution
      const upstreamExecutions = await this.prisma.nodeExecution.findMany({
        where: {
          executionId,
          nodeId: { in: sourceNodeIds },
        },
        select: { status: true },
      });

      // Check if every upstream node is in a terminal state
      for (const upstream of upstreamExecutions) {
        const terminalStates = ['completed', 'skipped', 'cancelled'];
        if (!terminalStates.includes(upstream.status)) {
          return false;
        }
      }

      return true;
    } catch (error) {
      this.logger.error(
        `Failed to check upstream completion for node ${nodeExec.nodeKey}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }

  /**
   * Called by the NodeExecutorService after a node completes successfully.
   *
   * Updates the execution totals and calls enqueueRunnableNodes() to
   * trigger downstream nodes that may now be ready.
   *
   * @param executionId - The workflow execution ID.
   * @param nodeKey - The key of the completed node.
   * @param nodeExecutionId - The NodeExecution ID.
   * @param output - The output data from the node.
   * @param score - The score data from the node (optional).
   * @param cost - The cost of execution.
   * @param cacheHit - Whether the result was served from cache.
   */
  async onNodeCompleted(
    executionId: string,
    nodeKey: string,
    nodeExecutionId: string,
    output: any,
    score: any,
    cost: number,
    cacheHit: boolean,
  ): Promise<void> {
    this.logger.log(
      `Node ${nodeKey} completed [${nodeExecutionId}] (cacheHit=${cacheHit}, cost=${cost})`,
    );

    try {
      // Update execution totals
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          totalCost: { increment: cost },
        },
      });

      // Defer completion check to break potential sync recursion:
      // onNodeCompleted -> checkWorkflowCompletion -> enqueueRunnableNodes
      // -> nodeExecutor.execute() -> onNodeCompleted -> …
      // In a deep DAG this would overflow the stack.
      await Promise.resolve().then(() =>
        this.checkWorkflowCompletion(executionId),
      );
    } catch (error) {
      this.logger.error(
        `Error handling node completion for ${nodeKey}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Called by the NodeExecutorService after a node fails.
   *
   * Updates the execution with error info and checks if the workflow
   * should be marked as failed (or if retry is possible).
   *
   * @param executionId - The workflow execution ID.
   * @param nodeKey - The key of the failed node.
   * @param nodeExecutionId - The NodeExecution ID.
   * @param error - The error message.
   * @param retryable - Whether the error is retryable.
   */
  async onNodeFailed(
    executionId: string,
    nodeKey: string,
    nodeExecutionId: string,
    error: string,
    retryable: boolean,
  ): Promise<void> {
    this.logger.warn(
      `Node ${nodeKey} failed [${nodeExecutionId}] (retryable=${retryable}): ${error}`,
    );

    try {
      if (retryable) {
        // Attempt retry: transition failed -> retrying -> queued
        const retried = await this.stateMachine.transition(
          nodeExecutionId,
          'failed' as NodeState,
          'retrying' as NodeState,
          this.prisma,
        );

        if (retried) {
          // Get current attempt count and increment
          const nodeExec = await this.prisma.nodeExecution.findUnique({
            where: { id: nodeExecutionId },
            select: { attempt: true },
          });

          const newAttempt = (nodeExec?.attempt ?? 1) + 1;

          if (newAttempt <= 3) {
            // Max 3 retries
            await this.prisma.nodeExecution.update({
              where: { id: nodeExecutionId },
              data: {
                attempt: newAttempt,
                idempotencyKey: this.generateIdempotencyKey(
                  executionId,
                  nodeExecutionId,
                  newAttempt,
                ),
              },
            });

            // Transition retrying -> queued
            await this.stateMachine.transition(
              nodeExecutionId,
              'retrying' as NodeState,
              'queued' as NodeState,
              this.prisma,
            );

            // Re-enqueue
            await this.enqueueRunnableNodes(executionId);
            return;
          }
        }
      }

      // Mark workflow as failed
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: 'failed',
          errorMessage: error,
          failedNodeId: nodeExecutionId,
          completedAt: new Date(),
        },
      });

      // Cancel all remaining pending nodes
      await this.cancelRemainingNodes(executionId);

      this.logger.log(
        `Workflow execution ${executionId} marked as failed due to node ${nodeKey}`,
      );
    } catch (err) {
      this.logger.error(
        `Error handling node failure for ${nodeKey}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Checks if the workflow execution is complete (all nodes in terminal states).
   *
   * If all nodes are completed, marks the execution as completed.
   * If there are completed nodes with pending downstream nodes, triggers
   * enqueueRunnableNodes() to continue the execution cascade.
   */
  private async checkWorkflowCompletion(executionId: string): Promise<void> {
    try {
      // Get all node executions for this workflow
      const nodeExecutions = await this.prisma.nodeExecution.findMany({
        where: { executionId },
        select: { status: true, nodeKey: true, layerIndex: true },
      });

      if (nodeExecutions.length === 0) {
        return;
      }

      // Count states
      const terminalStates = ['completed', 'skipped', 'cancelled', 'failed'];
      const terminalCount = nodeExecutions.filter((n) =>
        terminalStates.includes(n.status),
      ).length;

      const failedCount = nodeExecutions.filter(
        (n) => n.status === 'failed',
      ).length;

      const pendingCount = nodeExecutions.filter(
        (n) => n.status === 'pending',
      ).length;

      const runningCount = nodeExecutions.filter(
        (n) => n.status === 'running' || n.status === 'queued',
      ).length;

      this.logger.debug(
        `Execution ${executionId} progress: ${terminalCount}/${nodeExecutions.length} terminal, ` +
          `${failedCount} failed, ${pendingCount} pending, ${runningCount} running`,
      );

      // If all nodes are in terminal states, mark execution complete
      // Use optimistic lock (WHERE status = 'running') to prevent double-completion
      if (terminalCount === nodeExecutions.length) {
        const status =
          failedCount > 0 ? 'failed' : ('completed' as string);

        const updated = await this.prisma.workflowExecution.updateMany({
          where: {
            id: executionId,
            status: 'running', // Optimistic lock — only update if still running
          },
          data: {
            status,
            completedAt: new Date(),
          },
        });

        if (updated.count === 0) {
          this.logger.warn(
            `Optimistic lock failed: execution ${executionId} was already completed by another worker`,
          );
          return;
        }

        this.logger.log(
          `Workflow execution ${executionId} ${status} (${terminalCount} nodes)`,
        );
        return;
      }

      // If there are completed nodes and pending nodes, check if we can
      // enqueue more
      if (pendingCount > 0) {
        await this.enqueueRunnableNodes(executionId);
      }
    } catch (error) {
      this.logger.error(
        `Failed to check workflow completion for ${executionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Resumes a workflow execution after a server restart.
   *
   * Scans all pending nodes and enqueues those whose upstream
   * dependencies are already completed.
   *
   * @param executionId - The execution ID to resume.
   */
  async resume(executionId: string): Promise<void> {
    this.logger.log(`Resuming execution ${executionId}`);

    // Verify the execution exists and is still running
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id: executionId },
      select: { status: true },
    });

    if (!execution) {
      this.logger.warn(`Execution ${executionId} not found for resume`);
      return;
    }

    if (execution.status !== 'running') {
      this.logger.log(
        `Execution ${executionId} is in state "${execution.status}", not resuming`,
      );
      return;
    }

    await this.enqueueRunnableNodes(executionId);

    // Check if everything completed during the enqueue
    await this.checkWorkflowCompletion(executionId);
  }

  /**
   * Cancels a running workflow execution.
   *
   * Transitions all pending and queued nodes to cancelled,
   * and marks the execution as cancelled.
   *
   * @param executionId - The execution ID to cancel.
   */
  async cancel(executionId: string): Promise<void> {
    this.logger.log(`Cancelling execution ${executionId}`);

    try {
      // Cancel all pending nodes
      await this.prisma.nodeExecution.updateMany({
        where: {
          executionId,
          status: { in: ['pending', 'queued'] },
        },
        data: { status: 'cancelled' },
      });

      // Cancel all running nodes (mark as cancelled — actual running
      // BullMQ jobs will be cancelled separately)
      const runningNodes = await this.prisma.nodeExecution.findMany({
        where: {
          executionId,
          status: 'running',
        },
        select: { id: true },
      });

      await this.prisma.nodeExecution.updateMany({
        where: {
          executionId,
          status: 'running',
        },
        data: { status: 'cancelled' },
      });

      // Cancel any queued BullMQ jobs for this execution
      await this.cancelBullMQJobs(executionId, runningNodes.map((n) => n.id));

      // Mark execution as cancelled
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: 'cancelled',
          completedAt: new Date(),
        },
      });

      this.logger.log(`Execution ${executionId} cancelled`);
    } catch (error) {
      this.logger.error(
        `Failed to cancel execution ${executionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Cancels all remaining (pending/queued) nodes in an execution.
   * Used when a node failure causes the entire workflow to fail.
   */
  private async cancelRemainingNodes(executionId: string): Promise<void> {
    try {
      const cancelledNodes = await this.prisma.nodeExecution.findMany({
        where: {
          executionId,
          status: { in: ['pending', 'queued'] },
        },
        select: { id: true },
      });

      await this.prisma.nodeExecution.updateMany({
        where: {
          executionId,
          status: { in: ['pending', 'queued'] },
        },
        data: { status: 'cancelled' },
      });

      // Also cancel their BullMQ jobs
      await this.cancelBullMQJobs(
        executionId,
        cancelledNodes.map((n) => n.id),
      );
    } catch (error) {
      this.logger.error(
        `Failed to cancel remaining nodes for ${executionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Cancel BullMQ jobs for a set of NodeExecution IDs.
   * Runs all cancellations in parallel with error isolation.
   */
  private async cancelBullMQJobs(
    executionId: string,
    nodeExecutionIds: string[],
  ): Promise<void> {
    if (nodeExecutionIds.length === 0) {
      return;
    }

    this.logger.debug(
      `Cancelling ${nodeExecutionIds.length} BullMQ jobs for execution ${executionId}`,
    );

    await Promise.allSettled(
      nodeExecutionIds.map((id) =>
        this.aiTaskQueue?.cancelJob(id).catch((err) => {
          this.logger.warn(
            `Failed to cancel BullMQ job for NodeExecution ${id}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }),
      ),
    );
  }

  /**
   * Generates a deterministic idempotency key for a node execution.
   *
   * Format: `{executionId}:{nodeId}:attempt-{attemptNumber}`
   *
   * This ensures that even if the same node is retried, each attempt
   * has a unique key, preventing duplicate processing at the database level.
   *
   * @param executionId - The workflow execution ID.
   * @param nodeId - The node (or node execution) ID.
   * @param attempt - The attempt number (1-based).
   * @returns The idempotency key string.
   */
  private generateIdempotencyKey(
    executionId: string,
    nodeId: string,
    attempt: number,
  ): string {
    return `${executionId}:${nodeId}:attempt-${attempt}`;
  }
}
