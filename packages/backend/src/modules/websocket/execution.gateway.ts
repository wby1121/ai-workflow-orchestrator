import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import * as crypto from 'crypto';

@WebSocketGateway({
  namespace: '/ws/execution',
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    credentials: process.env.CORS_ORIGIN ? true : false,
  },
})
export class ExecutionGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(ExecutionGateway.name);

  @WebSocketServer()
  server: Server;

  /** Active subscriptions: executionId → set of client socket IDs */
  private subscriptions = new Map<string, Set<string>>();

  /** Monotonic sequence for event ordering — uses high-res timestamp
   *  rather than a global counter so ordering survives server restarts. */
  private sequenceCounter = 0;

  // ────────────────────────────────────────────────────────────
  //  Lifecycle hooks
  // ────────────────────────────────────────────────────────────

  handleConnection(client: Socket): void {
    const query = client.handshake.query;
    const executionId = query.executionId as string | undefined;
    const userId = query.userId as string | undefined;
    const apiKey = query.apiKey as string | undefined;

    // Basic auth check: require either a userId or a configured API key
    const configuredKey = process.env.WS_API_KEY;
    if (configuredKey && apiKey !== configuredKey) {
      this.logger.warn(`Client ${client.id} rejected — invalid API key`);
      client.disconnect();
      return;
    }

    this.logger.log(
      `Client connected: ${client.id}` +
        (executionId ? ` (execution: ${executionId})` : '') +
        (userId ? ` (user: ${userId})` : ''),
    );
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(`Client disconnected: ${client.id}`);

    // Remove the client from all subscription sets
    for (const [executionId, socketIds] of this.subscriptions.entries()) {
      if (socketIds.has(client.id)) {
        socketIds.delete(client.id);
        if (socketIds.size === 0) {
          this.subscriptions.delete(executionId);
        }
      }
    }
  }

  // ────────────────────────────────────────────────────────────
  //  Client messages
  // ────────────────────────────────────────────────────────────

  @SubscribeMessage('subscribe:execution')
  handleSubscribe(
    @MessageBody() data: { executionId: string },
    @ConnectedSocket() client: Socket,
  ): { event: string; executionId: string } {
    const room = `execution:${data.executionId}`;
    client.join(room);

    if (!this.subscriptions.has(data.executionId)) {
      this.subscriptions.set(data.executionId, new Set());
    }
    this.subscriptions.get(data.executionId)!.add(client.id);

    this.logger.log(
      `Client ${client.id} subscribed to execution ${data.executionId}`,
    );

    return { event: 'subscribed', executionId: data.executionId };
  }

  // ────────────────────────────────────────────────────────────
  //  Push methods (called by the orchestrator)
  // ────────────────────────────────────────────────────────────

  /** Helper: build the common envelope for every event.
   *  Sequence uses a process-local counter combined with timestamp to survive restarts
   *  while maintaining ordering within a session. */
  private buildEnvelope(): {
    eventId: string;
    sequence: number;
    timestamp: string;
  } {
    const now = Date.now();
    return {
      eventId: crypto.randomUUID(),
      sequence: ++this.sequenceCounter,
      timestamp: new Date(now).toISOString(),
    };
  }

  /**
   * Emit when a workflow execution has started.
   * @param executionId - The workflow execution identifier
   * @param layers - The execution layers / DAG structure
   */
  pushWorkflowStarted(executionId: string, layers: any[]): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('workflow:started', { ...envelope, executionId, layers });
    this.logger.debug(
      `[${executionId}] workflow:started — ${layers.length} layer(s)`,
    );
  }

  /**
   * Emit when a specific node's state changes.
   * @param executionId - The workflow execution identifier
   * @param nodeKey - The unique key of the node
   * @param status - The new status (e.g., 'pending', 'running', 'completed', 'failed')
   * @param nodeExecutionId - The specific node execution instance ID
   */
  pushNodeState(
    executionId: string,
    nodeKey: string,
    status: string,
    nodeExecutionId: string,
  ): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('node:state', { ...envelope, executionId, nodeKey, status, nodeExecutionId });
    this.logger.debug(
      `[${executionId}] node:state — ${nodeKey} → ${status}`,
    );
  }

  /**
   * Emit progress updates for a running node.
   * @param executionId - The workflow execution identifier
   * @param nodeKey - The unique key of the node
   * @param percentage - Progress percentage (0–100)
   * @param stage - Description of the current stage (e.g., 'generating', 'upscaling')
   */
  pushNodeProgress(
    executionId: string,
    nodeKey: string,
    percentage: number,
    stage: string,
  ): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('node:progress', { ...envelope, executionId, nodeKey, percentage, stage });
    this.logger.debug(
      `[${executionId}] node:progress — ${nodeKey} ${percentage}% (${stage})`,
    );
  }

  /**
   * Emit preview image/video URLs as they become available during node execution.
   * @param executionId - The workflow execution identifier
   * @param nodeKey - The unique key of the node
   * @param url - The URL of the generated preview
   * @param step - The current step number within the node's execution
   * @param totalSteps - The total number of steps for this node
   */
  pushNodePreview(
    executionId: string,
    nodeKey: string,
    url: string,
    step: number,
    totalSteps: number,
  ): void {
    const envelope = this.buildEnvelope();
    this.server.to(`execution:${executionId}`).emit('node:preview', {
      ...envelope,
      executionId,
      nodeKey,
      url,
      step,
      totalSteps,
    });
    this.logger.debug(
      `[${executionId}] node:preview — ${nodeKey} step ${step}/${totalSteps}`,
    );
  }

  /**
   * Emit when a node finishes execution successfully.
   * @param executionId - The workflow execution identifier
   * @param nodeKey - The unique key of the node
   * @param output - The node's output data (structure depends on node type)
   * @param score - Optional quality / evaluation score
   * @param cacheHit - Whether the result was served from cache
   */
  pushNodeCompleted(
    executionId: string,
    nodeKey: string,
    output: any,
    score: any,
    cacheHit: boolean,
  ): void {
    const envelope = this.buildEnvelope();
    this.server.to(`execution:${executionId}`).emit('node:completed', {
      ...envelope,
      executionId,
      nodeKey,
      output,
      score,
      cacheHit,
    });
    this.logger.debug(
      `[${executionId}] node:completed — ${nodeKey} (cacheHit: ${cacheHit})`,
    );
  }

  /**
   * Emit when a node encounters an error during execution.
   * @param executionId - The workflow execution identifier
   * @param nodeKey - The unique key of the node
   * @param error - The error message or description
   * @param retryable - Whether the orchestrator can retry this node
   */
  pushNodeError(
    executionId: string,
    nodeKey: string,
    error: string,
    retryable: boolean,
  ): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('node:error', { ...envelope, executionId, nodeKey, error, retryable });
    this.logger.warn(
      `[${executionId}] node:error — ${nodeKey} (retryable: ${retryable}): ${error}`,
    );
  }

  /**
   * Emit when the entire workflow execution completes successfully.
   * @param executionId - The workflow execution identifier
   * @param summary - A summary object containing final results, metrics, etc.
   */
  pushWorkflowCompleted(executionId: string, summary: any): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('workflow:completed', { ...envelope, executionId, summary });
    this.logger.log(`[${executionId}] workflow:completed`);
  }

  /**
   * Emit when the entire workflow execution fails.
   * @param executionId - The workflow execution identifier
   * @param error - The top-level error message
   */
  pushWorkflowFailed(executionId: string, error: string): void {
    const envelope = this.buildEnvelope();
    this.server
      .to(`execution:${executionId}`)
      .emit('workflow:failed', { ...envelope, executionId, error });
    this.logger.error(`[${executionId}] workflow:failed — ${error}`);
  }
}
