"use client";

import "@xyflow/react/dist/style.css";

import { WorkflowEditor } from "@/features/workflow-editor/components/workflow-editor";
import { PropertiesPanel } from "@/features/workflow-editor/components/panels/properties-panel";
import { QuickPanel } from "@/features/workflow-editor/components/quick-panel";
import { useExecutionWS } from "@/features/workflow-editor/hooks/use-execution-ws";

export default function WorkflowEditorPage() {
  // WebSocket: subscribe when execution starts
  useExecutionWS();

  return (
    <div className="flex h-full flex-col">
      {/* WorkflowEditor renders Toolbar + NodePalette + Canvas internally */}
      {/* PropertiesPanel is the right sidebar for editing selected node properties */}
      <div className="flex flex-1 overflow-hidden">
        <WorkflowEditor className="flex-1 min-w-0" />
        <PropertiesPanel className="w-80 shrink-0" />
      </div>

      {/* Quick Panel (floating) — appears on double-clicking a node */}
      <QuickPanel />
    </div>
  );
}
