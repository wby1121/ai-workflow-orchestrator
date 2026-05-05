'use client';

import { type ReactNode } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';
import type { WorkflowNodeData, PortDef, NodeExecutionStatus } from '../../types/nodes';
import { useExecutionStore } from '../../store/execution-store';

// ─── Execution status → border/indicator classes ─────────────────────────────

const STATUS_STYLES: Record<NodeExecutionStatus, {
  border: string;
  indicator: string;
  pulse: boolean;
}> = {
  idle: {
    border: 'border-neutral-700',
    indicator: 'bg-neutral-500',
    pulse: false,
  },
  queued: {
    border: 'border-yellow-500/60',
    indicator: 'bg-yellow-400',
    pulse: false,
  },
  running: {
    border: 'border-blue-500',
    indicator: 'bg-blue-400',
    pulse: true,
  },
  completed: {
    border: 'border-emerald-500',
    indicator: 'bg-emerald-400',
    pulse: false,
  },
  failed: {
    border: 'border-red-500',
    indicator: 'bg-red-400',
    pulse: false,
  },
  skipped: {
    border: 'border-neutral-600',
    indicator: 'bg-neutral-500',
    pulse: false,
  },
  cancelled: {
    border: 'border-neutral-600',
    indicator: 'bg-neutral-500',
    pulse: false,
  },
};

// ─── Props ───────────────────────────────────────────────────────────────────

interface BaseNodeProps {
  /** React Flow node props (injected by the canvas) */
  nodeProps: NodeProps;
  /** Optional custom icon component rendered left of the label */
  icon?: ReactNode;
  /** Content rendered between the input and output handle areas */
  children?: ReactNode;
  /** Optional CSS class overrides for the outer container */
  className?: string;
  /** Whether to render the progress bar at the bottom (default: true) */
  showProgressBar?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function BaseNode({
  nodeProps,
  icon,
  children,
  className,
  showProgressBar = true,
}: BaseNodeProps) {
  const data = nodeProps.data as WorkflowNodeData;
  const { selected, id } = nodeProps;
  const { label, inputs, outputs } = data;

  // Read execution state for this node from the execution store
  const nodeExecState = useExecutionStore((s) => s.nodeStates[id]);
  const execStatus: NodeExecutionStatus =
    (nodeExecState?.status as NodeExecutionStatus) ?? 'idle';
  const progress = nodeExecState?.progress ?? 0;
  const isRunning = execStatus === 'running';

  const styles = STATUS_STYLES[execStatus];

  return (
    <div
      className={cn(
        // Base shell
        'relative min-w-[200px] rounded-lg border-2 bg-neutral-900 shadow-lg transition-shadow',
        // Status border
        styles.border,
        // Glow on selection
        selected && 'shadow-[0_0_12px_rgba(99,102,241,0.35)] ring-1 ring-indigo-500/40',
        // Custom classes
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2">
        {/* Status indicator dot */}
        <span
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            styles.indicator,
            styles.pulse && 'animate-pulse',
          )}
        />
        {/* Icon */}
        {icon && <span className="shrink-0 text-neutral-400">{icon}</span>}
        {/* Label */}
        <span className="truncate text-sm font-medium text-neutral-200">
          {label}
        </span>
      </div>

      {/* Body */}
      <div className="relative px-3 py-2">
        {/* Input handles on the left */}
        {inputs.map((port: PortDef, index: number) => (
          <Handle
            key={port.id}
            type="target"
            position={Position.Left}
            id={port.id}
            style={{
              top: `${((index + 1) / (inputs.length + 1)) * 100}%`,
              transform: 'translateY(-50%)',
            }}
            className={cn(
              '!h-3 !w-3 !border-2 !bg-neutral-800',
              port.required
                ? '!border-indigo-500'
                : '!border-neutral-500',
            )}
            title={port.label}
          />
        ))}

        {/* Children in the middle */}
        <div className="min-h-[32px]">{children}</div>

        {/* Output handles on the right */}
        {outputs.map((port: PortDef, index: number) => (
          <Handle
            key={port.id}
            type="source"
            position={Position.Right}
            id={port.id}
            style={{
              top: `${((index + 1) / (outputs.length + 1)) * 100}%`,
              transform: 'translateY(-50%)',
            }}
            className="!h-3 !w-3 !border-2 !border-green-500 !bg-neutral-800"
            title={port.label}
          />
        ))}
      </div>

      {/* Running progress bar */}
      {isRunning && showProgressBar && (
        <div className="h-1 overflow-hidden rounded-b-lg bg-neutral-800">
          <div
            className="h-full bg-blue-500 transition-all duration-500 ease-out"
            style={{ width: `${Math.min(progress, 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
