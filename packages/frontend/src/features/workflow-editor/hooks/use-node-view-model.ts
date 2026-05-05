"use client";

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { type WorkflowNodeType } from "../types/nodes";
import { useWorkflowStore } from "../store/workflow-store";
import { useExecutionStore, type ExecutionStatus } from "../store/execution-store";

// ─── Node ViewModel ───────────────────────────────────────────────────────────

/**
 * Merged view of a workflow node's definition from the workflow store
 * and its runtime state from the execution store.
 *
 * This is the primary data type consumed by node renderers, inspector
 * panels, and tooltips.  It avoids exposing raw store internals to UI
 * components.
 */
export interface NodeViewModel {
  id: string;
  label: string;
  nodeType: WorkflowNodeType;
  params: Record<string, unknown>;
  inputs: { id: string; label: string; dataType: string; required?: boolean }[];
  outputs: { id: string; label: string; dataType: string }[];

  // Selection state
  isSelected: boolean;

  // Execution state (undefined when node has never been executed)
  status: ExecutionStatus | null;
  progress: number;
  result: unknown;
  error: NodeViewModelError | null;
  cached: boolean;

  // Preview
  previewUrl: string | null;
}

export interface NodeViewModelError {
  code: string;
  message: string;
  stack?: string;
}

// ─── Shallow comparison helper ────────────────────────────────────────────────

/**
 * Compares two NodeViewModel objects by value (shallow first level,
 * then recursive for params/inputs/outputs).
 */
function viewModelEqual(a: NodeViewModel | null, b: NodeViewModel | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.id !== b.id) return false;
  if (a.label !== b.label) return false;
  if (a.nodeType !== b.nodeType) return false;
  if (a.isSelected !== b.isSelected) return false;
  if (a.status !== b.status) return false;
  if (a.progress !== b.progress) return false;
  if (a.cached !== b.cached) return false;

  // Compare error
  const aErr = a.error;
  const bErr = b.error;
  if (aErr && bErr) {
    if (aErr.code !== bErr.code || aErr.message !== bErr.message) return false;
  } else if (aErr !== bErr) {
    return false;
  }

  // Compare preview
  if (a.previewUrl !== b.previewUrl) return false;

  // Compare params (shallow)
  const aParams = a.params;
  const bParams = b.params;
  const aKeys = Object.keys(aParams);
  const bKeys = Object.keys(bParams);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (aParams[key] !== bParams[key]) return false;
  }

  // Compare inputs (shallow)
  if (a.inputs.length !== b.inputs.length) return false;
  for (let i = 0; i < a.inputs.length; i++) {
    if (a.inputs[i].id !== b.inputs[i].id) return false;
    if (a.inputs[i].dataType !== b.inputs[i].dataType) return false;
  }

  // Compare outputs (shallow)
  if (a.outputs.length !== b.outputs.length) return false;
  for (let i = 0; i < a.outputs.length; i++) {
    if (a.outputs[i].id !== b.outputs[i].id) return false;
    if (a.outputs[i].dataType !== b.outputs[i].dataType) return false;
  }

  return true;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Returns a merged NodeViewModel for the given nodeId.
 *
 * Combines:
 *  - `workflowStore.nodesMap[id].data` (node definition: type, params, ports)
 *  - `workflowStore.selectedNodeId`     (selection state)
 *  - `executionStore.nodeStates[id]`    (runtime state: status, progress, error)
 *  - `executionStore.nodePreviews[id]`  (preview image URL)
 *
 * Performs shallow comparison to prevent unnecessary re-renders.
 *
 * @param nodeId - The workflow node ID to build the view model for.
 * @returns A NodeViewModel or `null` if the node does not exist.
 */
export function useNodeViewModel(nodeId: string): NodeViewModel | null {
  // Subscribe to fine-grained store slices to avoid broad re-renders
  const rfNode = useWorkflowStore((s) => s.nodesMap[nodeId] ?? null);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const nodeState = useExecutionStore((s) => s.nodeStates[nodeId] ?? null);
  const previewUrl = useExecutionStore((s) => s.nodePreviews[nodeId] ?? null);

  return useMemo<NodeViewModel | null>(() => {
    if (!rfNode?.data) return null;

    const data = rfNode.data;

    return {
      id: data.id,
      label: data.label,
      nodeType: data.type as WorkflowNodeType,
      params: data.params ?? {},
      inputs: (data.inputs ?? []).map((p) => ({
        id: p.id,
        label: p.label,
        dataType: p.dataType,
        required: p.required,
      })),
      outputs: (data.outputs ?? []).map((p) => ({
        id: p.id,
        label: p.label,
        dataType: p.dataType,
      })),
      isSelected: selectedNodeId === data.id,
      status: nodeState?.status ?? null,
      progress: nodeState?.progress ?? 0,
      result: nodeState?.result,
      error: nodeState?.error
        ? {
            code: nodeState.error.code,
            message: nodeState.error.message,
            stack: nodeState.error.stack,
          }
        : null,
      cached: nodeState?.cached ?? false,
      previewUrl,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    rfNode,
    selectedNodeId,
    nodeState?.status,
    nodeState?.progress,
    nodeState?.result,
    nodeState?.cached,
    nodeState?.error?.code,
    nodeState?.error?.message,
    previewUrl,
  ]);
}

// ─── useNodeViewModels (multiple nodes) ──────────────────────────────────────

/**
 * Builds view models for several nodes at once.
 * Useful for batch rendering without repeated hook calls.
 */
export function useNodeViewModels(nodeIds: string[]): Record<string, NodeViewModel | null> {
  const rfNodes = useWorkflowStore(
    useShallow((s) => {
      const map: Record<string, NodeViewModel["params"]> = {};
      for (const id of nodeIds) {
        map[id] = s.nodesMap[id] ?? null;
      }
      return map;
    }),
  );

  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const nodeStates = useExecutionStore(
    useShallow((s) => {
      const map: Record<string, any> = {};
      for (const id of nodeIds) {
        map[id] = s.nodeStates[id] ?? null;
      }
      return map;
    }),
  );

  const previewUrls = useExecutionStore(
    useShallow((s) => {
      const map: Record<string, string | null> = {};
      for (const id of nodeIds) {
        map[id] = s.nodePreviews[id] ?? null;
      }
      return map;
    }),
  );

  return useMemo(() => {
    const result: Record<string, NodeViewModel | null> = {};
    for (const id of nodeIds) {
      const rfNode: any = rfNodes[id];
      if (!rfNode?.data) {
        result[id] = null;
        continue;
      }
      const data = rfNode.data;
      const ns = nodeStates[id];

      result[id] = {
        id: data.id,
        label: data.label,
        nodeType: data.type as WorkflowNodeType,
        params: data.params ?? {},
        inputs: (data.inputs ?? []).map((p: any) => ({
          id: p.id,
          label: p.label,
          dataType: p.dataType,
          required: p.required,
        })),
        outputs: (data.outputs ?? []).map((p: any) => ({
          id: p.id,
          label: p.label,
          dataType: p.dataType,
        })),
        isSelected: selectedNodeId === data.id,
        status: ns?.status ?? null,
        progress: ns?.progress ?? 0,
        result: ns?.result,
        error: ns?.error
          ? { code: ns.error.code, message: ns.error.message }
          : null,
        cached: ns?.cached ?? false,
        previewUrl: previewUrls[id] ?? null,
      };
    }
    return result;
  }, [rfNodes, selectedNodeId, nodeStates, previewUrls, nodeIds]);
}
