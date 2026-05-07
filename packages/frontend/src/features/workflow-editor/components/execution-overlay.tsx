'use client';

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { XCircle, Loader2, CheckCircle, AlertCircle, Clock, SkipForward } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useExecutionStore, useExecutionRunning, type NodeExecutionState } from '../store/execution-store';

// ─── Status icon helper ───────────────────────────────────────────────────────

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'pending':
    case 'queued':
      return <Clock className="h-4 w-4 text-neutral-400" />;
    case 'running':
      return <Loader2 className="h-4 w-4 animate-spin text-blue-400" />;
    case 'completed':
      return <CheckCircle className="h-4 w-4 text-emerald-400" />;
    case 'failed':
      return <AlertCircle className="h-4 w-4 text-red-400" />;
    case 'skipped':
      return <SkipForward className="h-4 w-4 text-neutral-500" />;
    case 'cancelled':
      return <XCircle className="h-4 w-4 text-neutral-500" />;
    default:
      return <Clock className="h-4 w-4 text-neutral-400" />;
  }
}

// ─── Status bar colour ────────────────────────────────────────────────────────

function statusBarColor(status: string): string {
  switch (status) {
    case 'running':
      return 'bg-blue-500';
    case 'completed':
      return 'bg-emerald-500';
    case 'failed':
      return 'bg-red-500';
    case 'queued':
      return 'bg-yellow-500';
    default:
      return 'bg-neutral-600';
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ExecutionOverlay() {
  const { t } = useTranslation();
  const isRunning = useExecutionRunning();
  const overallProgress = useExecutionStore((s) => s.overallProgress);
  const nodeStates = useExecutionStore((s) => s.nodeStates);
  const cancelExecution = useExecutionStore((s) => s.cancelExecution);
  const totalCost = useExecutionStore((s) => s.totalCost);

  const handleCancel = useCallback(async () => {
    await cancelExecution();
  }, [cancelExecution]);

  if (!isRunning) return null;

  const nodeEntries = Object.entries(nodeStates);
  const completedCount = nodeEntries.filter(
    ([, ns]) => ns.status === 'completed' || ns.status === 'skipped' || ns.status === 'cancelled',
  ).length;

  return (
    <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center">
      {/* Semi-transparent backdrop */}
      <div className="pointer-events-auto absolute inset-0 bg-black/40 backdrop-blur-[1px]" />

      {/* Overlay panel */}
      <div className="pointer-events-auto relative w-full max-w-md rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl">
        {/* Header */}
        <div className="border-b border-neutral-800 px-5 py-4">
          <h3 className="text-sm font-semibold text-neutral-100">
            {t("editor.execution.running")}
          </h3>
          <p className="text-xs text-neutral-500">
            {completedCount} of {nodeEntries.length} nodes completed
          </p>
        </div>

        {/* Overall progress bar */}
        <div className="px-5 pt-4">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs text-neutral-400">{t("editor.execution.running")}</span>
            <span className="text-xs font-medium text-neutral-300">
              {overallProgress}%
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500 ease-out"
              style={{ width: `${Math.min(overallProgress, 100)}%` }}
            />
          </div>
        </div>

        {/* Node states list */}
        <div className="max-h-[300px] overflow-y-auto px-5 py-3">
          <div className="space-y-1.5">
            {nodeEntries.map(([nodeId, nodeState]: [string, NodeExecutionState]) => (
              <div
                key={nodeId}
                className="flex items-center gap-3 rounded-lg bg-neutral-800/50 px-3 py-2"
              >
                <StatusIcon status={nodeState.status} />

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-neutral-300">
                    {nodeId.slice(0, 20)}...
                  </p>

                  {/* Progress bar for running nodes */}
                  {nodeState.status === 'running' && (
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-neutral-700">
                      <div
                        className={cn('h-full rounded-full transition-all duration-300', statusBarColor(nodeState.status))}
                        style={{ width: `${Math.min(nodeState.progress, 100)}%` }}
                      />
                    </div>
                  )}

                  {/* Error for failed nodes */}
                  {nodeState.status === 'failed' && nodeState.error && (
                    <p className="mt-0.5 truncate text-[10px] text-red-400">
                      {nodeState.error.message}
                    </p>
                  )}
                </div>

                {/* Status badge */}
                <span
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase',
                    nodeState.status === 'running' && 'bg-blue-500/20 text-blue-300',
                    nodeState.status === 'completed' && 'bg-emerald-500/20 text-emerald-300',
                    nodeState.status === 'failed' && 'bg-red-500/20 text-red-300',
                    nodeState.status === 'queued' && 'bg-yellow-500/20 text-yellow-300',
                    (nodeState.status === 'pending') && 'bg-neutral-700 text-neutral-400',
                    (nodeState.status === 'skipped' || nodeState.status === 'cancelled') && 'bg-neutral-700 text-neutral-500',
                  )}
                >
                  {nodeState.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer with cost + cancel */}
        <div className="flex items-center justify-between border-t border-neutral-800 px-5 py-3">
          <div className="text-xs text-neutral-500">
            {totalCost > 0 && (
              <span>Cost: ${totalCost.toFixed(4)}</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className="flex items-center gap-1.5 rounded-lg border border-red-800/50 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-900/30"
          >
            <XCircle className="h-3.5 w-3.5" />
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
