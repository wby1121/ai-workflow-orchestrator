/**
 * Execution-state type definitions for the CineFlow workflow runtime.
 *
 * Every workflow node transitions through a finite set of states during its
 * lifecycle. This module defines the state machine, its valid transitions,
 * and the metadata structures that track execution progress.
 *
 * @packageDocumentation
 * @module execution
 */

// ─── Node State ───────────────────────────────────────────────────────────────

/**
 * All possible states a workflow node can occupy during execution.
 *
 * The lifecycle follows a directed state machine:
 * ```
 * pending → queued → running → completed
 *                        ↓
 *                     failed → retrying → queued
 * ```
 * Nodes in `failed` state can also be manually `skipped` or `cancelled`.
 *
 * @public
 */
export type NodeState =
  | 'pending'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'retrying'
  | 'skipped'
  | 'cancelled';

// ─── State Transition Table ───────────────────────────────────────────────────

/**
 * Maps each state to the set of states it can transition to.
 *
 * This table enforces the execution state machine at both the type level and
 * the runtime level. The {@link canTransition} function delegates to this map.
 *
 * @public
 */
export const NODE_STATE_TRANSITIONS: Record<NodeState, ReadonlySet<NodeState>> =
  {
    pending: new Set<NodeState>(['queued', 'skipped', 'cancelled']),
    queued: new Set<NodeState>(['running', 'cancelled']),
    running: new Set<NodeState>(['completed', 'failed']),
    completed: new Set<NodeState>([]),
    failed: new Set<NodeState>(['retrying', 'skipped', 'cancelled']),
    retrying: new Set<NodeState>(['queued']),
    skipped: new Set<NodeState>([]),
    cancelled: new Set<NodeState>([]),
  };

// ─── canTransition ────────────────────────────────────────────────────────────

/**
 * Checks whether a transition from `current` state to `next` state is valid
 * according to the CineFlow execution state machine.
 *
 * @param current - The current node state.
 * @param next - The desired next state.
 * @returns `true` if the transition is allowed.
 *
 * @example
 * ```ts
 * canTransition('running', 'completed'); // true
 * canTransition('running', 'pending');   // false
 * ```
 *
 * @public
 */
export function canTransition(current: NodeState, next: NodeState): boolean {
  const allowed = NODE_STATE_TRANSITIONS[current];
  return allowed ? allowed.has(next) : false;
}

// ─── Node Execution Schema ────────────────────────────────────────────────────

/**
 * Declarative schema that describes how a particular node type should be
 * executed by the runtime.
 *
 * Schemas are registered at startup and consulted by the execution engine
 * before dispatching a node to a handler.
 *
 * @public
 */
export interface NodeExecutionSchema {
  /** The node type this schema applies to */
  nodeType: string;
  /** JSON Schema or type descriptor for the node's input data shape */
  inputSchema: Record<string, unknown>;
  /** JSON Schema or type descriptor for the node's output data shape */
  outputSchema: Record<string, unknown>;
  /**
   * Maximum wall-clock time (in milliseconds) the node is allowed to run
   * before being forcefully timed out.
   */
  timeoutMs: number;
  /** Maximum number of automatic retries on failure (0 = no retries) */
  retry: number;
  /** Whether invoking this node with identical inputs always yields the same output */
  isIdempotent: boolean;
}

// ─── Node Runtime State ───────────────────────────────────────────────────────

/**
 * Runtime metadata tracked for a single node during workflow execution.
 *
 * The orchestration layer updates these fields as the node progresses through
 * its lifecycle. Consumers (frontend dashboard, monitoring, alerting) read
 * this state to display progress and diagnose failures.
 *
 * @public
 */
export interface NodeRuntimeState {
  /** The node's current lifecycle state */
  status: NodeState;
  /**
   * Estimated completion percentage (0-100).
   * `undefined` before the node begins or after it completes.
   */
  progress?: number;
  /** ISO-8601 timestamp of when execution started */
  startedAt?: string;
  /** ISO-8601 timestamp of when execution finished (success or failure) */
  completedAt?: string;
  /** Error information if the node is in `failed` state */
  error?: NodeError;
  /** Number of automatic retries attempted so far */
  retryCount?: number;
  /** Execution attempt number (1-based) */
  attempt?: number;
}

// ─── Node Error ───────────────────────────────────────────────────────────────

/**
 * Structured error payload attached to a failed node.
 *
 * @public
 */
export interface NodeError {
  /** Machine-readable error code */
  code: string;
  /** Human-readable error message */
  message: string;
  /** Optional stack trace (available in debug mode) */
  stack?: string;
  /** Arbitrary additional error context */
  details?: Record<string, unknown>;
}
