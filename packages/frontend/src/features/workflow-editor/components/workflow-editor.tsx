'use client';

import { useEffect, useCallback } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { useParams, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useWorkflowStore } from '../store/workflow-store';
import { useExecutionStore } from '../store/execution-store';
import { Canvas } from './canvas';
import { NodePalette } from './node-palette';
import { Toolbar } from './toolbar';
import { ExecutionOverlay } from './execution-overlay';
import { WorkflowNodeType } from '../types/nodes';
import { validateConnection } from '../utils/connection-validator';

// ─── Props ───────────────────────────────────────────────────────────────────

interface WorkflowEditorProps {
  /**
   * Workflow ID to load. If omitted, attempts to read `workflowId` from
   * the Next.js route params.
   */
  workflowId?: string;
  /**
   * Project ID for back-navigation. If omitted, reads from route params.
   */
  projectId?: string;
  /**
   * Additional class names for the root container.
   */
  className?: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * Top-level workflow editor component.
 *
 * Composes the toolbar, node palette, canvas, and execution overlay into
 * a complete node-based workflow editing experience.
 *
 * Must be wrapped in a ReactFlowProvider, which is included here.
 */
export function WorkflowEditor({
  workflowId: propWorkflowId,
  projectId: propProjectId,
  className,
}: WorkflowEditorProps) {
  const params = useParams();
  const router = useRouter();

  // Resolve IDs from props or route params
  const resolvedWorkflowId =
    propWorkflowId ?? (params.workflowId as string);
  const resolvedProjectId =
    propProjectId ?? (params.projectId as string);

  // ── Store ────────────────────────────────────────────────────────────────
  const loadWorkflow = useWorkflowStore((s) => s.loadWorkflow);
  const isLoading = useWorkflowStore((s) => s.isLoading);
  const error = useWorkflowStore((s) => s.error);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const setWorkflowDirty = useWorkflowStore((s) => s.setWorkflowDirty);
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onConnect = useWorkflowStore((s) => s.onConnect);

  const isRunning = useExecutionStore((s) => s.isRunning);

  // ── Load workflow on mount ───────────────────────────────────────────────
  useEffect(() => {
    if (resolvedWorkflowId) {
      loadWorkflow(resolvedWorkflowId);
    }
  }, [resolvedWorkflowId, loadWorkflow]);

  // ── Connect handler with validation ──────────────────────────────────────
  const handleConnect = useCallback(
    (connection: any) => {
      if (!connection.source || !connection.target) return;

      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);

      const result = validateConnection(
        sourceNode,
        targetNode,
        connection.sourceHandle,
        connection.targetHandle,
        nodes as any,
        edges,
      );

      if (!result.valid) {
        console.warn('[Connection rejected]', result.reason);
        return false;
      }

      return onConnect(connection);
    },
    [nodes, edges, onConnect],
  );

  // ── Back navigation ──────────────────────────────────────────────────────
  const handleBack = useCallback(() => {
    if (resolvedProjectId) {
      router.push(`/projects/${resolvedProjectId}`);
    } else {
      router.push('/projects');
    }
  }, [resolvedProjectId, router]);

  // ── Loading state ────────────────────────────────────────────────────────
  if (isLoading && !workflowId) {
    return (
      <div className={cn('flex h-full flex-col', className)}>
        <Toolbar onBack={handleBack} />
        <div className="flex flex-1 items-center justify-center bg-neutral-950">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
            <span className="text-sm text-neutral-500">
              Loading workflow...
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ── Error state ──────────────────────────────────────────────────────────
  if (error && !workflowId) {
    return (
      <div className={cn('flex h-full flex-col', className)}>
        <Toolbar onBack={handleBack} />
        <div className="flex flex-1 items-center justify-center bg-neutral-950">
          <div className="flex flex-col items-center gap-4">
            <p className="text-sm text-red-400">{error}</p>
            <button
              type="button"
              onClick={() => resolvedWorkflowId && loadWorkflow(resolvedWorkflowId)}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-300 transition-colors hover:bg-neutral-800"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Main editor ──────────────────────────────────────────────────────────
  return (
    <ReactFlowProvider>
      <div className={cn('flex h-full flex-col', className)}>
        {/* Top toolbar */}
        <Toolbar onBack={handleBack} />

        {/* Body: palette + canvas */}
        <div className="flex flex-1 overflow-hidden">
          {/* Node palette — fixed width left sidebar */}
          <aside className="w-56 shrink-0">
            <NodePalette />
          </aside>

          {/* Canvas area */}
          <main className="relative flex-1">
            <Canvas
              className="h-full w-full"
              onNodeDrop={(nodeType, position) => {
                // Drop handler is managed inside Canvas which calls addNode
                console.debug(`Node dropped: ${nodeType} at`, position);
              }}
            />

            {/* Execution overlay */}
            <ExecutionOverlay />
          </main>
        </div>
      </div>
    </ReactFlowProvider>
  );
}
