"use client";

import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
  type UseMutationOptions,
} from "@tanstack/react-query";
import apiClient from "@/lib/api-client";
import { useWorkflowStore } from "../store/workflow-store";
import { useExecutionStore } from "../store/execution-store";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface WorkflowResponse {
  id: string;
  name: string;
  description?: string;
  currentVersion: number;
  nodes: unknown[];
  edges: unknown[];
  params?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  tags?: string[];
}

export interface ExecuteWorkflowResponse {
  executionId: string;
}

export interface ExecuteWorkflowInput {
  workflowId: string;
  params?: Record<string, unknown>;
}

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const workflowKeys = {
  all: ["workflows"] as const,
  detail: (id: string) => ["workflows", id] as const,
};

// ─── useWorkflow ──────────────────────────────────────────────────────────────

/**
 * Fetches a single workflow by ID via GET /api/workflows/:id.
 * On success, also hydrates the workflow store.
 */
export function useWorkflow(
  id: string | undefined,
  options?: Omit<
    UseQueryOptions<WorkflowResponse, Error, WorkflowResponse>,
    "queryKey" | "queryFn"
  >,
) {
  const loadWorkflow = useWorkflowStore((s) => s.loadWorkflow);

  return useQuery<WorkflowResponse, Error>({
    queryKey: workflowKeys.detail(id!),
    queryFn: async () => {
      const res = (await apiClient.get(`/workflows/${id}`)) as {
        success: boolean;
        data: WorkflowResponse;
      };
      const data = res.data ?? (res as unknown as WorkflowResponse);

      // Hydrate the workflow store with the loaded data
      if (data && "nodes" in data) {
        loadWorkflow(id!);
      }

      return data as WorkflowResponse;
    },
    enabled: !!id,
    staleTime: 30_000,
    ...options,
  });
}

// ─── useExecuteWorkflow ──────────────────────────────────────────────────────

/**
 * Triggers workflow execution via POST /workflows/:id/execute.
 */
export function useExecuteWorkflow(
  options?: UseMutationOptions<
    ExecuteWorkflowResponse,
    Error,
    ExecuteWorkflowInput
  >,
) {
  const queryClient = useQueryClient();
  const startExecution = useExecutionStore((s) => s.startExecution);

  return useMutation<ExecuteWorkflowResponse, Error, ExecuteWorkflowInput>({
    mutationFn: async (input: ExecuteWorkflowInput) => {
      const res = (await apiClient.post(
        `/workflows/${input.workflowId}/execute`,
        input.params ?? {},
      )) as { data?: { executionId: string }; executionId?: string };
      const data = res.data ?? res;
      const executionId =
        "executionId" in data
          ? (data as { executionId: string }).executionId
          : (data as { id: string }).id;

      // Hydrate execution store
      startExecution(input.workflowId);

      return { executionId };
    },
    ...options,
  });
}

// ─── useSaveWorkflow ──────────────────────────────────────────────────────────

/**
 * Persists the current workflow graph via PUT /workflows/:id.
 */
export function useSaveWorkflow(
  options?: UseMutationOptions<void, Error, void>,
) {
  const queryClient = useQueryClient();
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const saveWorkflow = useWorkflowStore((s) => s.saveWorkflow);

  return useMutation<void, Error, void>({
    mutationFn: async () => {
      await saveWorkflow();
    },
    ...options,
  });
}

