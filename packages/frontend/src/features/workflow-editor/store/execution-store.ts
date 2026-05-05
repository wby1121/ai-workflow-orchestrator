import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import apiClient from "@/lib/api-client";

// ─── Types ────────────────────────────────────────────────────────────────────

/** Node execution state type (replaces @cineflow/shared dependency) */
type NodeState =
  | 'pending'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'retrying'
  | 'skipped'
  | 'cancelled';

export type ExecutionStatus = NodeState;

export interface NodeExecutionState {
  nodeId: string;
  status: ExecutionStatus;
  progress: number; // 0–100
  result?: unknown;
  error?: {
    code: string;
    message: string;
    stack?: string;
    details?: Record<string, unknown>;
  } | null;
  cached?: boolean;
  startedAt?: string;
  completedAt?: string;
}

/**
 * Raw WebSocket event payloads from the execution server.
 * These mirror the server's event contract.
 */
export interface WSExecutionEvent {
  type:
    | "node:state"
    | "node:completed"
    | "node:error"
    | "node:progress"
    | "node:preview"
    | "workflow:completed"
    | "workflow:failed";
  executionId: string;
  nodeId: string;
  /** Present for node:state events */
  status?: ExecutionStatus;
  /** Present for node:progress events (0–100) */
  progress?: number;
  /** Present for node:preview events */
  previewUrl?: string;
  /** Present for node:completed events */
  result?: unknown;
  /** Present for node:completed events */
  cached?: boolean;
  /** Present for node:error events */
  error?: {
    code: string;
    message: string;
    stack?: string;
    details?: Record<string, unknown>;
  } | null;
  /** Present for workflow:completed */
  totalCost?: number;
  /** Timestamp ISO string */
  timestamp?: string;
}

// ─── State & Actions ──────────────────────────────────────────────────────────

interface ExecutionActions {
  handleWSMessage: (event: WSExecutionEvent) => void;
  startExecution: (workflowId: string) => Promise<void>;
  cancelExecution: () => Promise<void>;
  hydrateFromSnapshot: (snapshot: {
    executionId: string;
    isRunning: boolean;
    nodeStates: Record<string, NodeExecutionState>;
    nodePreviews: Record<string, string>;
    overallProgress: number;
    totalCost: number;
  }) => void;
  reset: () => void;
  updateNodeState: (nodeId: string, partial: Partial<NodeExecutionState>) => void;
}

export interface ExecutionState {
  executionId: string | null;
  isRunning: boolean;
  nodeStates: Record<string, NodeExecutionState>;
  nodePreviews: Record<string, string>;
  overallProgress: number;
  totalCost: number;
  error: string | null;
}

type ExecutionStore = ExecutionState & ExecutionActions;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function computeOverallProgress(nodeStates: Record<string, NodeExecutionState>): number {
  const values = Object.values(nodeStates);
  if (values.length === 0) return 0;
  const total = values.reduce((sum, ns) => sum + ns.progress, 0);
  return Math.round(total / values.length);
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useExecutionStore = create<ExecutionStore>()(
  immer((set, get) => ({
    // ── Initial State ────────────────────────────────────────────────────────
    executionId: null,
    isRunning: false,
    nodeStates: {},
    nodePreviews: {},
    overallProgress: 0,
    totalCost: 0,
    error: null,

    // ── Actions ──────────────────────────────────────────────────────────────

    handleWSMessage: (event: WSExecutionEvent) => {
      set((state) => {
        const { nodeId } = event;

        switch (event.type) {
          case "node:state": {
            if (!nodeId) return;
            if (!state.nodeStates[nodeId]) {
              state.nodeStates[nodeId] = {
                nodeId,
                status: "pending",
                progress: 0,
              };
            }
            if (event.status) {
              state.nodeStates[nodeId].status = event.status;
            }
            if (event.timestamp && event.status === "running") {
              state.nodeStates[nodeId].startedAt = event.timestamp;
            }
            break;
          }

          case "node:progress": {
            if (!nodeId) return;
            if (!state.nodeStates[nodeId]) return;
            state.nodeStates[nodeId].progress = event.progress ?? 0;
            break;
          }

          case "node:completed": {
            if (!nodeId) return;
            state.nodeStates[nodeId] = {
              ...state.nodeStates[nodeId],
              nodeId,
              status: "completed",
              progress: 100,
              result: event.result,
              cached: event.cached ?? false,
              completedAt: event.timestamp ?? new Date().toISOString(),
            };
            break;
          }

          case "node:error": {
            if (!nodeId) return;
            state.nodeStates[nodeId] = {
              ...state.nodeStates[nodeId],
              nodeId,
              status: "failed",
              progress: state.nodeStates[nodeId]?.progress ?? 0,
              error: event.error ?? {
                code: "UNKNOWN",
                message: "An unknown error occurred",
              },
              completedAt: event.timestamp ?? new Date().toISOString(),
            };
            break;
          }

          case "node:preview": {
            if (!nodeId) return;
            if (event.previewUrl) {
              state.nodePreviews[nodeId] = event.previewUrl;
            }
            break;
          }

          case "workflow:completed": {
            state.isRunning = false;
            state.totalCost = event.totalCost ?? state.totalCost;
            break;
          }

          case "workflow:failed": {
            state.isRunning = false;
            state.error =
              event.error?.message ?? "Workflow execution failed";
            break;
          }
        }

        // Recompute overall progress
        state.overallProgress = computeOverallProgress(state.nodeStates);
      });
    },

    startExecution: async (workflowId: string) => {
      set((state) => {
        state.isRunning = true;
        state.nodeStates = {};
        state.nodePreviews = {};
        state.overallProgress = 0;
        state.totalCost = 0;
        state.error = null;
      });

      try {
        const res = (await apiClient.post(
          `/workflows/${workflowId}/execute`,
        )) as {
          executionId: string;
        };
        const execId = (res as { data?: { executionId: string } }).data?.executionId ?? (res as { executionId: string }).executionId;

        set((state) => {
          state.executionId = execId;
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to start execution";
        set((state) => {
          state.isRunning = false;
          state.error = message;
        });
        throw err;
      }
    },

    cancelExecution: async () => {
      const { executionId } = get();

      // Always reset UI state first (user clicked cancel, respect that)
      set((state) => {
        state.isRunning = false;
        for (const nodeState of Object.values(state.nodeStates)) {
          if (
            nodeState.status === "running" ||
            nodeState.status === "queued" ||
            nodeState.status === "pending"
          ) {
            nodeState.status = "cancelled";
          }
        }
      });

      // Then try to notify backend (best-effort, don't block UI)
      if (executionId) {
        try {
          await apiClient.post(`/executions/${executionId}/cancel`);
        } catch (_e) {
          // Backend cancel failed but UI already reset — acceptable
        }
      }
    },

    hydrateFromSnapshot: (snapshot) => {
      set((state) => {
        state.executionId = snapshot.executionId;
        state.isRunning = snapshot.isRunning;
        state.nodeStates = snapshot.nodeStates;
        state.nodePreviews = snapshot.nodePreviews;
        state.overallProgress = snapshot.overallProgress;
        state.totalCost = snapshot.totalCost;
      });
    },

    reset: () => {
      set((state) => {
        state.executionId = null;
        state.isRunning = false;
        state.nodeStates = {};
        state.nodePreviews = {};
        state.overallProgress = 0;
        state.totalCost = 0;
        state.error = null;
      });
    },

    updateNodeState: (nodeId: string, partial: Partial<NodeExecutionState>) => {
      set((state) => {
        if (!state.nodeStates[nodeId]) {
          state.nodeStates[nodeId] = {
            nodeId,
            status: "pending",
            progress: 0,
          };
        }
        Object.assign(state.nodeStates[nodeId], partial);
        state.overallProgress = computeOverallProgress(state.nodeStates);
      });
    },
  })),
);

// ─── Selectors ────────────────────────────────────────────────────────────────

export function useNodeExecutionState(nodeId: string) {
  return useExecutionStore((state) => state.nodeStates[nodeId] ?? null);
}

export function useNodePreview(nodeId: string): string | null {
  return useExecutionStore((state) => state.nodePreviews[nodeId] ?? null);
}

export function useExecutionProgress(): number {
  return useExecutionStore((state) => state.overallProgress);
}

export function useExecutionRunning(): boolean {
  return useExecutionStore((state) => state.isRunning);
}
