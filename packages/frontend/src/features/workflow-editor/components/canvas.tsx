'use client';

import { useCallback, useMemo, useRef } from 'react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { useWorkflowStore } from '../store/workflow-store';
import { useExecutionStore } from '../store/execution-store';
import { workflowNodeTypes } from './nodes';
import type { WorkflowNodeData } from '../types/nodes';

/**
 * Props accepted by the Canvas component.
 *
 * Most behaviour is driven by the zustand stores; these props add
 * opt-in override surface for integration into page-level layouts.
 */
interface CanvasProps {
  /** Optional additional class name for the wrapper */
  className?: string;
  /** Called when a node is dropped onto the canvas */
  onNodeDrop?: (nodeType: string, position: { x: number; y: number }) => void;
}

/**
 * The main React Flow canvas for the workflow editor.
 *
 * Renders the interactive node graph with:
 * - Custom node components via workflowNodeTypes
 * - Background grid (dots)
 * - Controls panel (zoom, fit-view, lock)
 * - MiniMap for overview navigation
 * - Drag-and-drop support from the NodePalette
 *
 * All node/edge state is managed by the useWorkflowStore zustand store.
 */
export function Canvas({ className, onNodeDrop }: CanvasProps) {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);

  // ── Store state ──────────────────────────────────────────────────────────
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const onConnect = useWorkflowStore((s) => s.onConnect);
  const addNode = useWorkflowStore((s) => s.addNode);
  const setSelectedNode = useWorkflowStore((s) => s.setSelectedNode);
  const updateNodeParams = useWorkflowStore((s) => s.updateNodeParams);

  const isRunning = useExecutionStore((s) => s.isRunning);

  // ── Drop handler (from NodePalette drag) ─────────────────────────────────
  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();

      const nodeType = event.dataTransfer.getData('application/reactflow');
      if (!nodeType) return;

      // Get the React Flow instance bounds to calculate drop position
      const wrapperBounds = reactFlowWrapper.current?.getBoundingClientRect();
      if (!wrapperBounds) return;

      const position = {
        x: event.clientX - wrapperBounds.left,
        y: event.clientY - wrapperBounds.top,
      };

      onNodeDrop?.(nodeType, position);
      addNode(nodeType as any, position);
    },
    [addNode, onNodeDrop],
  );

  const onDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // ── Node click → select ──────────────────────────────────────────────────
  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: any) => {
      setSelectedNode(node.id);
    },
    [setSelectedNode],
  );

  // ── Default edge options ─────────────────────────────────────────────────
  const defaultEdgeOptions = useMemo(
    () => ({
      type: 'smoothstep' as const,
      animated: true,
      style: { stroke: '#6366f1', strokeWidth: 2 },
      active: true,
    }),
    [],
  );

  // ── Disable interaction during execution ──────────────────────────────────

  const nodesDraggable = !isRunning;
  const nodesConnectable = !isRunning;
  const elementsSelectable = true;

  return (
    <div ref={reactFlowWrapper} className={className}>
      <ReactFlow
        nodes={nodes as any}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={onNodeClick}
        nodeTypes={workflowNodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        nodesDraggable={nodesDraggable}
        nodesConnectable={nodesConnectable}
        elementsSelectable={elementsSelectable}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        deleteKeyCode={['Backspace', 'Delete']}
        multiSelectionKeyCode="Shift"
        panOnDrag={[1, 2]}
        selectionOnDrag
        panOnScroll={false}
        zoomOnScroll={true}
        minZoom={0.1}
        maxZoom={4}
        colorMode="dark"
      >
        {/* Dot grid background */}
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#333"
        />

        {/* Controls: bottom-left */}
        <Controls
          position="bottom-left"
          className="!border-neutral-800 !bg-neutral-900 !shadow-lg"
        />

        {/* MiniMap: bottom-right */}
        <MiniMap
          position="bottom-right"
          nodeStrokeColor="#6366f1"
          nodeColor="#1e1b4b"
          nodeBorderRadius={8}
          maskColor="rgba(0,0,0,0.5)"
          className="!border-neutral-800 !rounded-lg !overflow-hidden"
          style={{ background: '#0a0a0a' }}
        />
      </ReactFlow>
    </div>
  );
}
