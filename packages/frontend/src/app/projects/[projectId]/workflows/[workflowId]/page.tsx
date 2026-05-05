"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { WorkflowEditor } from "@/features/workflow-editor/components/workflow-editor";
import { NodePalette } from "@/features/workflow-editor/components/node-palette";
import { PropertiesPanel } from "@/features/workflow-editor/components/panels/properties-panel";
import { QuickPanel } from "@/features/workflow-editor/components/quick-panel";
import { ExecutionOverlay } from "@/features/workflow-editor/components/execution-overlay";
import { useWorkflowStore } from "@/features/workflow-editor/store/workflow-store";
import { useExecutionStore } from "@/features/workflow-editor/store/execution-store";
import { useExecutionWS } from "@/features/workflow-editor/hooks/use-execution-ws";
import { useWorkflow } from "@/features/workflow-editor/hooks/use-workflow-query";
import { ArrowLeft, Save, Play, Layers, GitBranch } from "lucide-react";
import Topbar from "@/components/layout/topbar";

export default function WorkflowEditorPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.projectId as string;
  const workflowId = params.workflowId as string;

  const store = useWorkflowStore();
  const execStore = useExecutionStore();
  const [isSaving, setIsSaving] = useState(false);

  const { data: workflow, isLoading, isError, error, refetch } = useWorkflow(workflowId);

  // WebSocket: subscribe when execution starts
  useExecutionWS();

  // Load workflow data into store when fetched
  useEffect(() => {
    if (workflow) {
      store.loadWorkflow(workflowId);
    }
  }, [workflow, workflowId]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await store.saveWorkflow();
    } catch (e) {
      console.error("Save failed:", e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRun = async () => {
    try {
      await execStore.startExecution(workflowId);
    } catch (e) {
      console.error("Execution failed:", e);
    }
  };

  const nodeCount = store.nodes.length;
  const edgeCount = store.edges.length;

  if (isLoading) {
    return (
      <div className="flex h-full flex-col">
        <Topbar />
        <div className="flex flex-1 items-center justify-center text-neutral-500">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
            <span className="text-sm">Loading workflow...</span>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !workflow) {
    return (
      <div className="flex h-full flex-col">
        <Topbar />
        <div className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-4 text-neutral-500">
            <p className="text-sm text-red-400">
              {error instanceof Error ? error.message : "Failed to load workflow"}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-300 transition-colors hover:bg-neutral-800"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-800 bg-neutral-900/50 px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(`/projects/${projectId}`)}
            className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-sm font-semibold text-neutral-100">
              {store.workflowName || workflow.name}
            </h1>
            <p className="text-xs text-neutral-500">v{workflow.currentVersion}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-4 text-xs text-neutral-500 mr-2">
            <span className="flex items-center gap-1"><Layers className="h-3 w-3" />{nodeCount} nodes</span>
            <span className="flex items-center gap-1"><GitBranch className="h-3 w-3" />{edgeCount} edges</span>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || execStore.isRunning}
            className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-1.5 text-sm font-medium text-neutral-300 transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {isSaving ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={execStore.isRunning}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {execStore.isRunning ? "Running..." : "Run"}
          </button>
        </div>
      </header>

      {/* Editor body: Palette | Canvas | Properties */}
      <div className="flex flex-1 overflow-hidden">
        <NodePalette />
        <div className="flex-1 relative">
          <ReactFlowProvider>
            <WorkflowEditor />
          </ReactFlowProvider>
          {execStore.isRunning && <ExecutionOverlay />}
        </div>
        <PropertiesPanel />
      </div>

      {/* Quick Panel (floating) */}
      <QuickPanel />
    </div>
  );
}
