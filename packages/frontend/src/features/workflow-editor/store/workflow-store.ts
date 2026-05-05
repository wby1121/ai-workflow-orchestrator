import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import {
  type Node,
  type Edge,
  type Connection,
  type NodeChange,
  type EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
} from "@xyflow/react";
import {
  WorkflowNodeType,
  NODE_TYPE_REGISTRY,
  type WorkflowNode,
  type WorkflowEdge,
  getInputPorts,
  getOutputPorts,
} from "../types/nodes";
import apiClient from "@/lib/api-client";

// ─── Helpers ──────────────────────────────────────────────────────────────────

let nextNodeId = 1;

function generateNodeId(): string {
  return `wf-node-${Date.now()}-${nextNodeId++}`;
}

function generateEdgeId(): string {
  return `wf-edge-${Date.now()}-${nextNodeId++}`;
}

function createDefaultNodeData(
  type: WorkflowNodeType,
  position: { x: number; y: number },
): WorkflowNode {
  const defaults = NODE_TYPE_REGISTRY[type] ?? {};
  const nodeTypeStr = type as string;

  return {
    id: generateNodeId(),
    type: nodeTypeStr,
    label: nodeTypeStr.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()),
    position,
    inputs: getInputPorts(nodeTypeStr).map((p) => ({ id: p.id, label: p.label, dataType: p.dataType })),
    outputs: getOutputPorts(nodeTypeStr).map((p) => ({ id: p.id, label: p.label, dataType: p.dataType })),
    params: { ...defaults } as Record<string, unknown>,
  };
}

function workflowEdgeToReactFlowEdge(edge: any): Edge {
  return {
    id: edge.id,
    source: edge.sourceNodeKey ?? edge.sourceNodeId ?? edge.sourceId ?? edge.source,
    target: edge.targetNodeKey ?? edge.targetNodeId ?? edge.targetId ?? edge.target,
    sourceHandle: edge.sourcePortId ?? edge.sourcePort ?? edge.sourceHandle ?? null,
    targetHandle: edge.targetPortId ?? edge.targetPort ?? edge.targetHandle ?? null,
    data: {},
  };
}

function reactFlowEdgeToWorkflowEdge(edge: Edge): any {
  return {
    sourceNodeKey: edge.source,
    targetNodeKey: edge.target,
    sourcePortId: (edge.sourceHandle as string) ?? "output",
    targetPortId: (edge.targetHandle as string) ?? "input",
  };
}

// ─── State & Actions ──────────────────────────────────────────────────────────

interface WorkflowActions {
  loadWorkflow: (id: string) => Promise<void>;
  addNode: (type: WorkflowNodeType, position: { x: number; y: number }) => void;
  removeNode: (id: string) => void;
  updateNodeParams: (id: string, params: Record<string, unknown>) => void;
  onConnect: (connection: Connection) => boolean;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  setSelectedNode: (id: string | null) => void;
  saveWorkflow: () => Promise<void>;
  setWorkflowDirty: (dirty: boolean) => void;
  resetWorkflow: () => void;
}

export interface WorkflowState {
  workflowId: string | null;
  workflowName: string;
  isDirty: boolean;
  nodes: Node<WorkflowNode>[];
  nodesMap: Record<string, Node<WorkflowNode>>;
  edges: Edge[];
  selectedNodeId: string | null;
  isLoading: boolean;
  error: string | null;
}

type WorkflowStore = WorkflowState & WorkflowActions;

// ─── Store ────────────────────────────────────────────────────────────────────

export const useWorkflowStore = create<WorkflowStore>()(
  immer((set, get) => ({
    // ── Initial State ────────────────────────────────────────────────────────
    workflowId: null,
    workflowName: "",
    isDirty: false,
    nodes: [],
    nodesMap: {},
    edges: [],
    selectedNodeId: null,
    isLoading: false,
    error: null,

    // ── rebuildNodesMap helper ───────────────────────────────────────────────
    // (called internally after mutating nodes[])

    // ── Actions ──────────────────────────────────────────────────────────────

    loadWorkflow: async (id: string) => {
      set((state) => {
        state.isLoading = true;
        state.error = null;
      });

      try {
        const res = (await apiClient.get(`/workflows/${id}`)) as {
          success: boolean;
          data: {
            id: string;
            name: string;
            nodes: WorkflowNode[];
            edges: WorkflowEdge[];
          };
        };
        const data = res.data ?? (res as unknown as { id: string; name: string; nodes: WorkflowNode[]; edges: WorkflowEdge[] });

        // Support both wrapped { success, data } and flat responses
        const workflowData = "success" in res ? (res as any).data : res;

        const reactFlowNodes: Node<WorkflowNode>[] = workflowData.nodes.map(
          (n: any, i: number) => ({
            id: n.id || n.nodeKey,
            type: n.type || n.nodeType || "image_gen",
            position: n.position ?? { x: n.positionX ?? 200, y: n.positionY ?? (100 + i * 150) },
            data: {
              ...n,
              nodeType: n.type || n.nodeType,
              inputs: n.inputPorts || n.inputs || [],
              outputs: n.outputPorts || n.outputs || [],
            },
          }),
        );

        const nodesMap: Record<string, Node<WorkflowNode>> = {};
        for (const node of reactFlowNodes) {
          nodesMap[node.id] = node;
        }

        set((state) => {
          state.workflowId = workflowData.id;
          state.workflowName = workflowData.name;
          state.nodes = reactFlowNodes;
          state.nodesMap = nodesMap;
          state.edges = (workflowData.edges ?? []).map(workflowEdgeToReactFlowEdge);
          state.isDirty = false;
          state.isLoading = false;
          state.error = null;
          state.selectedNodeId = null;
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to load workflow";
        set((state) => {
          state.isLoading = false;
          state.error = message;
        });
      }
    },

    addNode: (type: WorkflowNodeType, position: { x: number; y: number }) => {
      const nodeData = createDefaultNodeData(type, position);
      const rfNode: Node<WorkflowNode> = {
        id: nodeData.id,
        type: nodeData.type,
        position,
        data: nodeData,
      };

      set((state) => {
        state.nodes.push(rfNode);
        state.nodesMap[rfNode.id] = rfNode;
        state.isDirty = true;
      });
    },

    removeNode: (id: string) => {
      set((state) => {
        state.nodes = state.nodes.filter((n) => n.id !== id);
        delete state.nodesMap[id];
        state.edges = state.edges.filter(
          (e) => e.source !== id && e.target !== id,
        );
        if (state.selectedNodeId === id) {
          state.selectedNodeId = null;
        }
        state.isDirty = true;
      });
    },

    updateNodeParams: (id: string, params: Record<string, unknown>) => {
      set((state) => {
        const node = state.nodesMap[id];
        if (!node) return;

        // Merge params into node.data
        const merged = { ...node.data.params, ...params };
        // Update in nodesMap
        state.nodesMap[id] = {
          ...node,
          data: { ...node.data, params: merged },
        };
        // Update in nodes[] (find by reference — since immer proxies, mutating
        // the array element in-place is safe)
        const idx = state.nodes.findIndex((n) => n.id === id);
        if (idx !== -1) {
          state.nodes[idx] = state.nodesMap[id];
        }
        state.isDirty = true;
      });
    },

    onConnect: (connection: Connection): boolean => {
      // Prevent duplicate edges
      const { edges } = get();
      const duplicate = edges.some(
        (e) =>
          e.source === connection.source &&
          e.target === connection.target &&
          e.sourceHandle === connection.sourceHandle &&
          e.targetHandle === connection.targetHandle,
      );
      if (duplicate) return false;

      const edgeId = generateEdgeId();
      const newEdge: Edge = {
        id: edgeId,
        source: connection.source!,
        target: connection.target!,
        sourceHandle: connection.sourceHandle ?? undefined,
        targetHandle: connection.targetHandle ?? undefined,
        type: "smoothstep",
        animated: true,
      };

      set((state) => {
        state.edges.push(newEdge);
        state.isDirty = true;
      });
      return true;
    },

    onNodesChange: (changes: NodeChange[]) => {
      set((state) => {
        state.nodes = applyNodeChanges(changes, state.nodes) as Node<WorkflowNode>[];
        // Rebuild nodesMap
        state.nodesMap = {};
        for (const node of state.nodes) {
          state.nodesMap[node.id] = node;
        }
        state.isDirty = true;
      });
    },

    onEdgesChange: (changes: EdgeChange[]) => {
      set((state) => {
        state.edges = applyEdgeChanges(changes, state.edges);
        state.isDirty = true;
      });
    },

    setSelectedNode: (id: string | null) => {
      set((state) => {
        state.selectedNodeId = id;
      });
    },

    saveWorkflow: async () => {
      const { workflowId, nodes, edges } = get();
      if (!workflowId) throw new Error("No workflow loaded");

      // Convert React Flow edges back to WorkflowEdge format
      const workflowEdges = edges
        .filter(e => e.source && e.target)
        .map(reactFlowEdgeToWorkflowEdge);
      const workflowNodes = nodes.map((n) => ({
        nodeKey: n.id,
        type: (n.data as any).nodeType ?? n.type ?? 'image_gen',
        label: (n.data as any).label ?? n.type ?? 'Node',
        positionX: n.position.x,
        positionY: n.position.y,
        params: (n.data as any).params ?? {},
        inputPorts: (n.data as any).inputs ?? [],
        outputPorts: (n.data as any).outputs ?? [],
      }));

      const payload = {
        nodes: workflowNodes,
        edges: workflowEdges,
      };

      try {
        await apiClient.put(`/workflows/${workflowId}`, payload);
        set((state) => {
          state.isDirty = false;
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to save workflow";
        set((state) => {
          state.error = message;
        });
        throw err;
      }
    },

    setWorkflowDirty: (dirty: boolean) => {
      set((state) => {
        state.isDirty = dirty;
      });
    },

    resetWorkflow: () => {
      set((state) => {
        state.workflowId = null;
        state.workflowName = "";
        state.isDirty = false;
        state.nodes = [];
        state.nodesMap = {};
        state.edges = [];
        state.selectedNodeId = null;
        state.isLoading = false;
        state.error = null;
      });
    },
  })),
);

// ─── Selectors ────────────────────────────────────────────────────────────────

export function useSelectedNode() {
  return useWorkflowStore((state) => {
    if (!state.selectedNodeId) return null;
    return state.nodesMap[state.selectedNodeId] ?? null;
  });
}

export function useWorkflowDirty() {
  return useWorkflowStore((state) => state.isDirty);
}

export function useWorkflowNodeCount() {
  return useWorkflowStore((state) => state.nodes.length);
}

export function useWorkflowEdgeCount() {
  return useWorkflowStore((state) => state.edges.length);
}
