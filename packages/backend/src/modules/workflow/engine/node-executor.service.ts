import {
  Injectable,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { MockProviderService } from './mock-provider.service';
import { DagResolverService } from './dag-resolver.service';
import { StateMachineService, NodeState } from './state-machine.service';
import { WorkflowOrchestratorService } from './workflow-orchestrator.service';
import { computeExecutionKey } from '../../../../../shared/src/utils/hash';

/**
 * Orchestrator method interface used to break the circular dependency between
 * NodeExecutorService and WorkflowOrchestratorService.
 *
 * NestJS's forwardRef resolves this to WorkflowOrchestratorService at runtime.
 */
export interface OrchestratorCallbacks {
  onNodeCompleted(
    executionId: string,
    nodeKey: string,
    nodeExecutionId: string,
    output: any,
    score: any,
    cost: number,
    cacheHit: boolean,
  ): Promise<void>;

  onNodeFailed(
    executionId: string,
    nodeKey: string,
    nodeExecutionId: string,
    error: string,
    retryable: boolean,
  ): Promise<void>;
}

/**
 * Executes a single workflow node by dispatching to the appropriate
 * provider (mock or real), managing caching, snapshotting inputs,
 * saving results, and notifying the orchestrator upon completion.
 */
@Injectable()
export class NodeExecutorService {
  private readonly logger = new Logger(NodeExecutorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mockProvider: MockProviderService,
    private readonly dagResolver: DagResolverService,
    private readonly stateMachine: StateMachineService,
    @Inject(forwardRef(() => WorkflowOrchestratorService))
    private readonly orchestrator: OrchestratorCallbacks,
  ) {}

  /**
   * Execute a single node in the workflow.
   *
   * This is the original entry point used when running synchronously
   * (e.g. for legacy compatibility). It loads the workflow, resolves
   * inputs, then delegates to executeWithResolvedInputs().
   *
   * In the BullMQ workflow, this is no longer called directly by the
   * orchestrator; instead the orchestrator enqueues to BullMQ and the
   * processor calls executeWithResolvedInputs().
   *
   * @param nodeExecution - The NodeExecution record to execute.
   * @param workflow - The parent workflow definition with nodes and edges.
   */
  async execute(
    nodeExecution: any,
    workflow: any,
  ): Promise<void> {
    const nodeExecId: string = nodeExecution.id;
    const executionId: string = nodeExecution.executionId;

    this.logger.log(
      `Executing node ${nodeExecution.nodeKey} (${nodeExecution.nodeType}) [${nodeExecId}]`,
    );

    try {
      // =========================================================
      // Step 1: Resolve and freeze input snapshot
      // =========================================================
      const resolvedInputs = await this.resolveAndFreeze(nodeExecution, workflow);

      // Update the NodeExecution with frozen input snapshot
      await this.prisma.nodeExecution.update({
        where: { id: nodeExecId },
        data: {
          resolvedInputsSnapshot: resolvedInputs as any,
        },
      });

      // =========================================================
      // Step 2: Compute execution key and check cache
      // =========================================================
      const modelId = (resolvedInputs.modelId ??
        (resolvedInputs.model as string) ??
        'default') as string;

      const executionKey = computeExecutionKey(
        {
          type: nodeExecution.nodeType,
          params: resolvedInputs as Record<string, unknown>,
        },
        modelId,
      );

      // Check NodeCache for existing result
      const cachedResult = await this.prisma.nodeCache.findUnique({
        where: { executionKey },
      });

      if (cachedResult) {
        this.logger.debug(
          `Cache HIT for node ${nodeExecution.nodeKey} (key=${executionKey})`,
        );

        // Update execution record with cache hit info
        await this.prisma.nodeExecution.update({
          where: { id: nodeExecId },
          data: {
            cacheHit: true,
            executionKey,
            outputAssets: cachedResult.outputAssets,
            outputMetadata: cachedResult.outputMetadata as any,
            prompt: (resolvedInputs.prompt as string) ?? null,
            modelId,
            seed: (resolvedInputs.seed as number) ?? null,
          },
        });

        // Transition to completed
        await this.stateMachine.transition(
          nodeExecId,
          'running' as NodeState,
          'completed' as NodeState,
          this.prisma,
        );

        // Notify orchestrator
        await this.orchestrator.onNodeCompleted(
          executionId,
          nodeExecution.nodeKey,
          nodeExecId,
          cachedResult.outputMetadata as Record<string, unknown>,
          cachedResult.score as Record<string, unknown> | null,
          0,
          true,
        );

        return;
      }

      // =========================================================
      // Step 3: Delegate to executeWithResolvedInputs for the rest
      // =========================================================
      const result = await this.executeWithResolvedInputs(
        nodeExecId,
        resolvedInputs,
      );

      // =========================================================
      // Step 4: Notify orchestrator
      // =========================================================
      await this.orchestrator.onNodeCompleted(
        executionId,
        nodeExecution.nodeKey,
        nodeExecId,
        result.output,
        result.score,
        result.cost,
        result.cacheHit ?? false,
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      this.logger.error(
        `Node execution failed for ${nodeExecution.nodeKey} (${nodeExecId}): ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );

      // Transition to failed state
      const transitioned = await this.stateMachine.transition(
        nodeExecId,
        'running' as NodeState,
        'failed' as NodeState,
        this.prisma,
      );

      if (transitioned) {
        await this.prisma.nodeExecution.update({
          where: { id: nodeExecId },
          data: {
            errorMessage,
            errorRetryable: this.isRetryableError(error),
          },
        });

        await this.orchestrator.onNodeFailed(
          executionId,
          nodeExecution.nodeKey,
          nodeExecId,
          errorMessage,
          this.isRetryableError(error),
        );
      }

      // Re-throw so callers (including BullMQ processor) know it failed
      throw error;
    }
  }

  /**
   * Execute a node with pre-resolved inputs (skips the resolve step).
   *
   * Called by the BullMQ AiTaskProcessor after the orchestrator has
   * already resolved and frozen the inputs. This method:
   *   1. Computes executionKey and checks NodeCache for cache hit.
   *   2. If cache hit, returns cached result without calling provider.
   *   3. If cache miss, dispatches to the appropriate provider (mock/real).
   *   4. Saves results to the Asset table via DagResolver.
   *   5. Transitions NodeExecution to completed.
   *   6. Writes to NodeCache for future cache hits.
   *
   * Does NOT call orchestrator.onNodeCompleted/onNodeFailed -- that
   * is the responsibility of the caller (AiTaskProcessor).
   *
   * @param nodeExecutionId - The NodeExecution ID (must exist in DB).
   * @param resolvedInputs - Pre-resolved input parameters snapshot.
   * @returns Object containing output, score, cost, cacheHit, assetIds.
   * @throws Error if execution fails (caller handles retry logic).
   */
  async executeWithResolvedInputs(
    nodeExecutionId: string,
    resolvedInputs: Record<string, unknown>,
  ): Promise<{
    output: Record<string, unknown>;
    score: Record<string, unknown> | null;
    cost: number;
    cacheHit: boolean;
    assetIds: string[];
  }> {
    // Load the current NodeExecution state
    const nodeExecution = await this.prisma.nodeExecution.findUnique({
      where: { id: nodeExecutionId },
      select: {
        id: true,
        nodeId: true,
        nodeKey: true,
        nodeType: true,
        executionId: true,
        modelId: true,
        prompt: true,
        seed: true,
        attempt: true,
      },
    });

    if (!nodeExecution) {
      throw new Error(`NodeExecution ${nodeExecutionId} not found`);
    }

    const executionId = nodeExecution.executionId;
    const nodeKey = nodeExecution.nodeKey;
    const nodeType = nodeExecution.nodeType;
    const nodeId = nodeExecution.nodeId;

    this.logger.debug(
      `Executing node ${nodeKey} (${nodeType}) [${nodeExecutionId}] with pre-resolved inputs`,
    );

    // =============================================================
    // Step 1: Compute execution key and check cache
    // =============================================================
    const modelId = (resolvedInputs.modelId ??
      (resolvedInputs.model as string) ??
      nodeExecution.modelId ??
      'default') as string;

    const executionKey = computeExecutionKey(
      {
        type: nodeType,
        params: resolvedInputs as Record<string, unknown>,
      },
      modelId,
    );

    // Check NodeCache for existing result
    const cachedResult = await this.prisma.nodeCache.findUnique({
      where: { executionKey },
    });

    if (cachedResult) {
      this.logger.debug(
        `Cache HIT for node ${nodeKey} (key=${executionKey})`,
      );

      // Update execution record with cache hit info
      await this.prisma.nodeExecution.update({
        where: { id: nodeExecutionId },
        data: {
          cacheHit: true,
          executionKey,
          outputAssets: cachedResult.outputAssets,
          outputMetadata: cachedResult.outputMetadata as any,
          prompt: (resolvedInputs.prompt as string) ?? nodeExecution.prompt,
          modelId,
          seed: (resolvedInputs.seed as number) ?? nodeExecution.seed,
          durationMs: 0,
          completedAt: new Date(),
        },
      });

      // Transition to completed
      await this.stateMachine.transition(
        nodeExecutionId,
        'running' as NodeState,
        'completed' as NodeState,
        this.prisma,
      );

      return {
        output: cachedResult.outputMetadata as Record<string, unknown>,
        score: cachedResult.score as Record<string, unknown> | null,
        cost: 0,
        cacheHit: true,
        assetIds: cachedResult.outputAssets,
      };
    }

    // =============================================================
    // Step 2: Cache miss — execute via provider
    // =============================================================
    this.logger.debug(
      `Cache MISS for node ${nodeKey} (key=${executionKey})`,
    );

    const startTime = Date.now();

    // Determine which provider to call based on node type
    let output: Record<string, unknown>;
    let score: Record<string, unknown> | null = null;
    let cost = 0;

    if (nodeType === 'image_gen') {
      const result = await this.mockProvider.generateImage(
        resolvedInputs as any,
      );
      output = result as unknown as Record<string, unknown>;
      score = result.score as unknown as Record<string, unknown>;
      cost = result.cost;

      // Update NodeExecution with structured fields
      await this.prisma.nodeExecution.update({
        where: { id: nodeExecutionId },
        data: {
          modelId: result.modelId,
          prompt: (resolvedInputs.prompt as string) ?? null,
          seed: result.seed,
          executionKey,
        },
      });
    } else if (nodeType === 'video_gen') {
      const result = await this.mockProvider.generateVideo(
        resolvedInputs as any,
      );
      output = result as unknown as Record<string, unknown>;
      score = result.score as unknown as Record<string, unknown>;
      cost = result.cost;

      await this.prisma.nodeExecution.update({
        where: { id: nodeExecutionId },
        data: {
          modelId: result.modelId,
          prompt: (resolvedInputs.prompt as string) ?? null,
          seed: result.seed,
          executionKey,
        },
      });
    } else {
      // Default to text generation for script, character, scene, storyboard nodes
      const result = await this.mockProvider.generateText(
        resolvedInputs as any,
      );
      output = result as unknown as Record<string, unknown>;
      score = result.score as unknown as Record<string, unknown>;
      cost = result.cost;

      await this.prisma.nodeExecution.update({
        where: { id: nodeExecutionId },
        data: {
          modelId: result.modelId,
          prompt: (resolvedInputs.prompt as string) ?? null,
          executionKey,
        },
      });
    }

    const durationMs = Date.now() - startTime;

    // Update timing
    await this.prisma.nodeExecution.update({
      where: { id: nodeExecutionId },
      data: {
        durationMs,
        startedAt: new Date(startTime),
        completedAt: new Date(),
      },
    });

    // =============================================================
    // Step 3: Save results to Asset table via DagResolver
    // =============================================================
    await this.dagResolver.saveNodeOutput(
      executionId,
      nodeExecutionId,
      output,
      score,
    );

    // =============================================================
    // Step 4: Transition to completed
    // =============================================================
    const transitioned = await this.stateMachine.transition(
      nodeExecutionId,
      'running' as NodeState,
      'completed' as NodeState,
      this.prisma,
    );

    if (!transitioned) {
      throw new Error(
        `Failed to transition NodeExecution ${nodeExecutionId} to completed. ` +
          'It may have been cancelled or already completed by another worker.',
      );
    }

    // =============================================================
    // Step 5: Write to NodeCache for future cache hits
    // =============================================================
    let assetIds: string[] = [];
    try {
      const updatedExec = await this.prisma.nodeExecution.findUnique({
        where: { id: nodeExecutionId },
        select: { outputAssets: true, outputMetadata: true },
      });

      assetIds = updatedExec?.outputAssets ?? [];

      await this.prisma.nodeCache.upsert({
        where: { executionKey },
        update: {
          outputAssets: assetIds,
          outputMetadata: (updatedExec?.outputMetadata as any) ?? {},
          score: score as any,
          costUsd: cost,
          generationTimeMs: durationMs,
        },
        create: {
          executionKey,
          nodeId,
          nodeType,
          nodeVersion: '1.0',
          inputHash: executionKey,
          modelId,
          modelVersion: '1.0',
          paramsHash: executionKey,
          outputAssets: assetIds,
          outputMetadata: (updatedExec?.outputMetadata as any) ?? {},
          score: score as any,
          costUsd: cost,
          generationTimeMs: durationMs,
        },
      });
    } catch (cacheError) {
      this.logger.warn(
        `Failed to update cache for node ${nodeKey}: ${
          cacheError instanceof Error ? cacheError.message : String(cacheError)
        }`,
      );
    }

    this.logger.log(
      `Node ${nodeKey} [${nodeExecutionId}] generated in ${durationMs}ms (cost=${cost})`,
    );

    return {
      output,
      score,
      cost,
      cacheHit: false,
      assetIds,
    };
  }

  /**
   * Resolves and freezes the input snapshot for a node execution.
   *
   * Collects upstream assets, finds the nearest consistency config,
   * and merges everything into a single resolved input parameter set.
   *
   * @param nodeExecution - The NodeExecution record.
   * @param workflow - The parent workflow definition.
   * @returns The resolved input parameters snapshot.
   */
  async resolveAndFreeze(
    nodeExecution: any,
    workflow: any,
  ): Promise<Record<string, unknown>> {
    try {
      const nodeId: string = nodeExecution.nodeId;
      const executionId: string = nodeExecution.executionId;

      // Get the node definition from workflow
      const workflowNode = workflow.nodes?.find(
        (n: any) => n.id === nodeId || n.nodeKey === nodeExecution.nodeKey,
      );

      // Collect upstream assets
      const upstreamAssets = await this.dagResolver.collectUpstreamAssets(
        nodeId,
        executionId,
      );

      // Find upstream consistency config
      const consistencyConfig = this.dagResolver.findConsistencyConfig(
        nodeId,
        workflow.edges ?? [],
        workflow.nodes ?? [],
      );

      // Build execution params by merging
      const executionParams = this.dagResolver.buildExecutionParams(
        {
          id: nodeId,
          params:
            (nodeExecution.inputParams as Record<string, unknown>) ??
            workflowNode?.params ??
            {},
          inputPorts: workflowNode?.inputPorts ?? [],
        },
        upstreamAssets,
        consistencyConfig ? consistencyConfig.params : null,
      );

      return executionParams;
    } catch (error) {
      this.logger.error(
        `Failed to resolve input snapshot for NodeExecution ${nodeExecution.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );

      // Return input params as fallback
      return (nodeExecution.inputParams as Record<string, unknown>) ?? {};
    }
  }

  /**
   * Saves an AITask snapshot for the node execution.
   * This provides an audit trail of the generation request and response.
   */
  private async saveAiTaskSnapshot(
    nodeExecId: string,
    workflow: any,
    resolvedInputs: Record<string, unknown>,
    output: Record<string, unknown>,
    cost: number,
    durationMs: number,
  ): Promise<void> {
    try {
      const nodeExecution = await this.prisma.nodeExecution.findUnique({
        where: { id: nodeExecId },
        select: {
          executionId: true,
          nodeId: true,
          nodeKey: true,
          modelId: true,
          execution: {
            select: {
              workflow: {
                select: { projectId: true },
              },
            },
          },
        },
      });

      if (!nodeExecution) {
        return;
      }

      await this.prisma.aiTask.create({
        data: {
          nodeExecutionId: nodeExecId,
          projectId: nodeExecution.execution.workflow.projectId,
          taskType: this.inferTaskType(nodeExecution.nodeKey),
          modelId: nodeExecution.modelId ?? 'default',
          modelVersion: '1.0',
          provider: 'mock',
          status: 'completed',
          requestEndpoint: `/${nodeExecution.nodeKey}`,
          requestSummary: resolvedInputs as any,
          responseSummary: (output.score as any) ?? (output as any),
          resultAssetIds: (output.assets as Array<{ id: string }>)?.map(
            (a: { id: string }) => a.id,
          ) ?? [],
          costUsd: cost,
          durationMs,
          attempt: 1,
          storageTier: 'hot',
        },
      });

      this.logger.debug(
        `Saved AITask snapshot for NodeExecution ${nodeExecId}`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to save AITask snapshot for NodeExecution ${nodeExecId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private inferTaskType(nodeKey: string): string {
    if (nodeKey.includes('video')) return 'video_gen';
    if (nodeKey.includes('image') || nodeKey.includes('img')) return 'image_gen';
    return 'llm_parse';
  }

  private isRetryableError(error: unknown): boolean {
    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      // Network or transient errors are retryable
      if (
        message.includes('timeout') ||
        message.includes('network') ||
        message.includes('rate limit') ||
        message.includes('too many requests') ||
        message.includes('service unavailable') ||
        message.includes('internal server error')
      ) {
        return true;
      }
    }
    return false;
  }
}
