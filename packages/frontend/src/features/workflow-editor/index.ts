/**
 * @cineflow/frontend — Workflow Editor feature module
 *
 * The interactive React Flow-based workflow canvas for composing AI
 * video generation pipelines.
 *
 * ## Exports
 *
 * ### Components
 * | Export | Description |
 * |--------|-------------|
 * | {@link WorkflowEditor} | Top-level editor (toolbar + palette + canvas + overlay) |
 * | {@link Canvas} | React Flow canvas (nodes, edges, drag-and-drop) |
 * | {@link NodePalette} | Draggable node library sidebar |
 * | {@link Toolbar} | Save, run, version controls |
 * | {@link ExecutionOverlay} | Semi-transparent execution progress panel |
 *
 * ### Node Components (for customisation)
 * | Export | Description |
 * |--------|-------------|
 * | {@link BaseNode} | Shared node shell (handles, header, progress bar) |
 * | {@link ScriptInputNode} | Script input node |
 * | {@link ImageGenNode} | Image generation node |
 * | {@link VideoGenNode} | Video generation node |
 * | {@link ConsistencyConfigNode} | Consistency config node |
 * | {@link CharacterConfigNode} | Character config node |
 * | {@link workflowNodeTypes} | Registry mapping type → component |
 *
 * ### Stores
 * | Export | Description |
 * |--------|-------------|
 * | {@link useWorkflowStore} | Nodes, edges, save/load state |
 * | {@link useExecutionStore} | Execution state, WebSocket events |
 *
 * ### Utilities
 * | Export | Description |
 * |--------|-------------|
 * | {@link validateConnection} | Edge connection validation |
 * | {@link createDefaultNodeData} | Create default node data |
 * | {@link mergeNodeParams} | Merge user params with defaults |
 *
 * ### Types
 * | Export | Description |
 * |--------|-------------|
 * | {@link WorkflowNodeData} | React Flow node data payload |
 * | {@link PortDef} | Port definition |
 * | {@link WorkflowRFNode} | Typed React Flow node |
 * | {@link NodeTypeMeta} | Node display metadata |
 * | {@link NODE_DEFAULTS} | Default params per node type |
 * | {@link NODE_TYPE_META} | Metadata per node type |
 *
 * @packageDocumentation
 */

// ─── Main component ───────────────────────────────────────────────────────────
export { WorkflowEditor } from './components/workflow-editor';

// ─── Canvas & supporting components ───────────────────────────────────────────
export { Canvas } from './components/canvas';
export { NodePalette } from './components/node-palette';
export { Toolbar } from './components/toolbar';
export { ExecutionOverlay } from './components/execution-overlay';

// ─── Custom node components ───────────────────────────────────────────────────
export { BaseNode } from './components/nodes/base-node';
export { ScriptInputNode } from './components/nodes/script-input-node';
export { ImageGenNode } from './components/nodes/image-gen-node';
export { VideoGenNode } from './components/nodes/video-gen-node';
export { ConsistencyConfigNode } from './components/nodes/consistency-config-node';
export { CharacterConfigNode } from './components/nodes/character-config-node';
export { workflowNodeTypes } from './components/nodes';

// ─── Stores ───────────────────────────────────────────────────────────────────
export {
  useWorkflowStore,
  useSelectedNode,
  useWorkflowDirty,
  useWorkflowNodeCount,
  useWorkflowEdgeCount,
} from './store/workflow-store';
export type { WorkflowState } from './store/workflow-store';

export {
  useExecutionStore,
  useNodeExecutionState,
  useNodePreview,
  useExecutionProgress,
  useExecutionRunning,
} from './store/execution-store';
export type {
  ExecutionStatus,
  NodeExecutionState,
  WSExecutionEvent,
  ExecutionState,
} from './store/execution-store';

// ─── UI Store ──────────────────────────────────────────────────────────────────
export {
  useUIStore,
  useIsBuildMode,
  useIsTuneMode,
  useRightPanelOpen,
  useQuickPanelFocusedNode,
} from './store/ui-store';
export type { UIState, EditorMode, RightPanelTab } from './store/ui-store';

// ─── Hooks (new) ───────────────────────────────────────────────────────────────
export { useExecutionWS } from './hooks/use-execution-ws';
export {
  useWorkflow,
  useExecuteWorkflow,
  useSaveWorkflow,
  workflowKeys,
} from './hooks/use-workflow-query';
export type {
  WorkflowResponse,
  ExecuteWorkflowResponse,
  ExecuteWorkflowInput,
} from './hooks/use-workflow-query';
export {
  useNodeViewModel,
  useNodeViewModels,
} from './hooks/use-node-view-model';
export type { NodeViewModel, NodeViewModelError } from './hooks/use-node-view-model';

// ─── Panels (new) ──────────────────────────────────────────────────────────────
export { PropertiesPanel } from './components/panels/properties-panel';
export { PromptEditor } from './components/panels/prompt-editor';
export { ModelSelector } from './components/panels/model-selector';
export { ConsistencyPanel } from './components/panels/consistency-panel';
export { QuickPanel } from './components/quick-panel';

// ─── Utilities ────────────────────────────────────────────────────────────────
export { validateConnection, isCompatible } from './utils/connection-validator';
export { createDefaultNodeData, mergeNodeParams } from './utils/node-defaults';

// ─── Types ────────────────────────────────────────────────────────────────────
export {
  PortDataType,
  WorkflowNodeType,
  NODE_TYPE_META,
  NODE_DEFAULTS,
  getInputPorts,
  getOutputPorts,
} from './types/nodes';
export type {
  WorkflowNodeData,
  PortDef,
  WorkflowRFNode,
  WorkflowNodeComponent,
  NodeExecutionStatus,
  NodeTypeMeta,
} from './types/nodes';
