import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * All possible states a workflow node can occupy during execution.
 */
export const NODE_STATES = [
  'pending',
  'queued',
  'running',
  'completed',
  'failed',
  'retrying',
  'skipped',
  'cancelled',
] as const;

export type NodeState = (typeof NODE_STATES)[number];

/**
 * Valid state transition table.
 * Maps each state to the set of states it can transition to.
 */
export const NODE_STATE_TRANSITIONS: Record<NodeState, NodeState[]> = {
  pending: ['queued', 'skipped'],
  queued: ['running', 'cancelled'],
  running: ['completed', 'failed', 'cancelled'],
  completed: [],
  failed: ['retrying'],
  retrying: ['queued'],
  skipped: [],
  cancelled: [],
};

/**
 * Centralised state machine for workflow node execution.
 *
 * Validates and atomically transitions node states in the database using
 * optimistic locking (WHERE status = from). This ensures that concurrent
 * workers cannot duplicate transitions.
 */
@Injectable()
export class StateMachineService {
  private readonly logger = new Logger(StateMachineService.name);

  /**
   * Returns true if the transition from `from` to `to` is allowed by
   * the state machine definition.
   */
  canTransition(from: NodeState, to: NodeState): boolean {
    const allowed = NODE_STATE_TRANSITIONS[from];
    if (!allowed) {
      return false;
    }
    return allowed.includes(to);
  }

  /**
   * Atomically transitions a node execution from one state to another.
   *
   * Uses optimistic locking: the UPDATE only succeeds if the current row
   * still has status = `from`. Returns `true` if exactly one row was updated.
   *
   * @param nodeExecutionId - The NodeExecution ID to transition.
   * @param from - The expected current state.
   * @param to - The desired next state.
   * @param prisma - PrismaService instance (allows injecting transactional client).
   */
  async transition(
    nodeExecutionId: string,
    from: NodeState,
    to: NodeState,
    prisma: PrismaService,
  ): Promise<boolean> {
    if (!this.canTransition(from, to)) {
      this.logger.warn(
        `Invalid state transition: ${from} -> ${to} for NodeExecution ${nodeExecutionId}`,
      );
      return false;
    }

    try {
      const result = await prisma.nodeExecution.updateMany({
        where: {
          id: nodeExecutionId,
          status: from,
        },
        data: { status: to },
      });

      if (result.count === 0) {
        this.logger.warn(
          `Optimistic lock failed for NodeExecution ${nodeExecutionId}: ` +
            `expected status "${from}" but current status differs`,
        );
        return false;
      }

      this.logger.debug(
        `NodeExecution ${nodeExecutionId} transitioned: ${from} -> ${to}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to transition NodeExecution ${nodeExecutionId} from ${from} to ${to}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
