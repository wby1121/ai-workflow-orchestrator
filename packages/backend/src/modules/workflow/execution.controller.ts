import {
  Controller,
  Get,
  Post,
  Param,
  ParseUUIDPipe,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { WorkflowOrchestratorService } from './engine/workflow-orchestrator.service';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Controller for executing, cancelling, and querying workflows.
 */
@Controller('workflows')
export class ExecutionController {
  private readonly logger = new Logger(ExecutionController.name);

  constructor(
    private readonly orchestrator: WorkflowOrchestratorService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Execute a workflow by its ID.
   *
   * Creates a new workflow execution, topologically sorts the DAG,
   * creates NodeExecution records, and begins executing runnable nodes.
   *
   * @param id - The workflow UUID.
   * @returns The execution ID.
   */
  @Post(':id/execute')
  async execute(@Param('id', ParseUUIDPipe) id: string) {
    const { executionId } = await this.orchestrator.execute(id);
    return { success: true, data: { executionId } };
  }

  /**
   * Cancel a running workflow execution.
   *
   * Transitions all pending/queued/running nodes to cancelled
   * and marks the execution as cancelled.
   *
   * @param id - The workflow execution ID (not the workflow ID).
   */
  @Post(':id/execute/cancel')
  async cancel(@Param('id', ParseUUIDPipe) id: string) {
    await this.orchestrator.cancel(id);
    return { success: true, message: 'Execution cancelled' };
  }

  /**
   * Resume a workflow execution after a server restart.
   */
  @Post(':id/execute/resume')
  async resume(@Param('id', ParseUUIDPipe) id: string) {
    await this.orchestrator.resume(id);
    return { success: true, message: 'Execution resumed' };
  }
}

/**
 * Controller for querying execution state.
 *
 * These endpoints are read-only and return execution data for
 * the frontend dashboard, monitoring, and WebSocket reconnection.
 */
@Controller('executions')
export class ExecutionQueryController {
  private readonly logger = new Logger(ExecutionQueryController.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Get a workflow execution by its ID, including node executions.
   */
  @Get(':id')
  async getExecution(@Param('id', ParseUUIDPipe) id: string) {
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id },
      include: {
        nodeExecutions: {
          orderBy: [{ layerIndex: 'asc' }, { nodeKey: 'asc' }],
          include: {
            node: {
              select: {
                id: true,
                nodeKey: true,
                type: true,
                label: true,
              },
            },
          },
        },
        snapshots: {
          orderBy: { snapshotAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!execution) {
      throw new NotFoundException(`Execution with ID "${id}" not found`);
    }

    return { success: true, data: execution };
  }

  /**
   * Get the execution snapshot for UI reconnection/restoration.
   *
   * The snapshot contains the full graph state (nodes, edges, layers,
   * and their current statuses) which allows the frontend to reconstruct
   * the execution view after a WebSocket disconnect.
   */
  @Get(':id/snapshot')
  async getSnapshot(@Param('id', ParseUUIDPipe) id: string) {
    const execution = await this.prisma.workflowExecution.findUnique({
      where: { id },
      include: {
        workflow: {
          select: {
            id: true,
            name: true,
            nodes: true,
            edges: true,
          },
        },
        nodeExecutions: {
          orderBy: [{ layerIndex: 'asc' }, { nodeKey: 'asc' }],
          select: {
            id: true,
            nodeId: true,
            nodeKey: true,
            nodeType: true,
            status: true,
            attempt: true,
            layerIndex: true,
            cacheHit: true,
            outputMetadata: true,
            errorMessage: true,
            queuedAt: true,
            startedAt: true,
            completedAt: true,
            durationMs: true,
            upstreamAssetRefs: true,
          },
        },
      },
    });

    if (!execution) {
      throw new NotFoundException(`Execution with ID "${id}" not found`);
    }

    // Build a snapshot object suitable for the frontend
    const snapshot = {
      executionId: id,
      workflowId: execution.workflowId,
      workflowName: execution.workflow.name,
      status: execution.status,
      layersSnapshot: execution.layersSnapshot,
      totalLayers: execution.totalLayers,
      totalCost: execution.totalCost,
      totalDurationMs: execution.totalDurationMs,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      errorMessage: execution.errorMessage,
      nodes: execution.nodeExecutions.map((ne) => ({
        id: ne.nodeId,
        nodeExecutionId: ne.id,
        nodeKey: ne.nodeKey,
        nodeType: ne.nodeType,
        status: ne.status,
        attempt: ne.attempt,
        layerIndex: ne.layerIndex,
        cacheHit: ne.cacheHit,
        outputMetadata: ne.outputMetadata,
        errorMessage: ne.errorMessage,
        queuedAt: ne.queuedAt,
        startedAt: ne.startedAt,
        completedAt: ne.completedAt,
        durationMs: ne.durationMs,
      })),
      // Include workflow DAG structure for the graph editor
      dag: {
        nodes: execution.workflow.nodes,
        edges: execution.workflow.edges,
      },
    };

    return { success: true, data: snapshot };
  }

  /**
   * List all executions for a specific workflow.
   */
  @Get('workflow/:workflowId')
  async listByWorkflow(
    @Param('workflowId', ParseUUIDPipe) workflowId: string,
  ) {
    const executions = await this.prisma.workflowExecution.findMany({
      where: { workflowId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        _count: {
          select: { nodeExecutions: true },
        },
      },
    });

    return { success: true, data: executions };
  }
}
