/**
 * @cineflow/shared -- Common types, enums, interfaces, and utilities
 * shared across the CineFlow monorepo (backend, frontend, workers).
 *
 * @packageDocumentation
 */

// ─── Types ────────────────────────────────────────────────────────────────────
export type {
  Port,
  WorkflowNode,
  WorkflowEdge,
  WorkflowDefinition,
} from './types/workflow';
export { PortDataType, WorkflowNodeType, NODE_TYPE_REGISTRY } from './types/workflow';
export type { NodeTypeDefaultParams } from './types/workflow';

export type {
  NodeExecutionSchema,
  NodeRuntimeState,
} from './types/execution';
export { NODE_STATE_TRANSITIONS, canTransition } from './types/execution';

export type {
  UnifiedImageInput,
  UnifiedVideoInput,
  ReferenceImage,
  ConsistencyParams,
  GenerationOutput,
  ModelCapabilities,
} from './types/provider';
export { ProviderErrorCode, ProviderError } from './types/provider';

// ─── Utilities ────────────────────────────────────────────────────────────────
export { topologicalSort, resolveUpstream, wouldCreateCycle } from './utils/dag';
export type { DagLayer, DagLevel } from './utils/dag';

export { computeExecutionKey, simpleHash } from './utils/hash';
