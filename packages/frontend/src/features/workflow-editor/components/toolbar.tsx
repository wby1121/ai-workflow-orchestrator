'use client';

import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Save,
  Play,
  ArrowLeft,
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWorkflowStore, useWorkflowDirty } from '../store/workflow-store';
import { useExecutionStore, useExecutionRunning } from '../store/execution-store';

// ─── Props ───────────────────────────────────────────────────────────────────

interface ToolbarProps {
  /** Callback to navigate back to the project page */
  onBack?: () => void;
  /** Callback when the workflow name is saved */
  onNameSaved?: (newName: string) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function Toolbar({ onBack, onNameSaved }: ToolbarProps) {
  const { t } = useTranslation();
  const workflowName = useWorkflowStore((s) => s.workflowName);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const saveWorkflow = useWorkflowStore((s) => s.saveWorkflow);
  const setWorkflowDirty = useWorkflowStore((s) => s.setWorkflowDirty);
  const isDirty = useWorkflowDirty();
  const isRunning = useExecutionRunning();
  const startExecution = useExecutionStore((s) => s.startExecution);

  const [isEditingName, setIsEditingName] = useState(false);
  const [editName, setEditName] = useState(workflowName);
  const [isSaving, setIsSaving] = useState(false);
  const [isRunningState, setIsRunningState] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync editName when workflowName changes externally
  const handleNameBlur = useCallback(() => {
    setIsEditingName(false);
    const trimmed = editName.trim();
    if (trimmed && trimmed !== workflowName) {
      useWorkflowStore.getState().workflowName; // keep reference
      // We mutate via zustand — update the store directly
      useWorkflowStore.setState({ workflowName: trimmed });
      setWorkflowDirty(true);
      onNameSaved?.(trimmed);
    }
  }, [editName, workflowName, setWorkflowDirty, onNameSaved]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setError(null);
    try {
      await saveWorkflow();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : t('workflow.failedToSave');
      setError(message);
    } finally {
      setIsSaving(false);
    }
  }, [saveWorkflow, t]);

  const handleRun = useCallback(async () => {
    if (!workflowId) return;
    setIsRunningState(true);
    setError(null);
    try {
      await startExecution(workflowId);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : t('workflow.failedToStart');
      setError(message);
    } finally {
      setIsRunningState(false);
    }
  }, [workflowId, startExecution]);

  return (
    <header className="flex h-14 items-center justify-between border-b border-neutral-800 bg-neutral-900/80 px-4 backdrop-blur-sm">
      {/* Left section */}
      <div className="flex items-center gap-3">
        {/* Back button */}
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}

        {/* Editable workflow name */}
        {isEditingName ? (
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={handleNameBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleNameBlur();
              if (e.key === 'Escape') {
                setEditName(workflowName);
                setIsEditingName(false);
              }
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm font-semibold text-neutral-100 outline-none ring-1 ring-indigo-500/50 focus:ring-2"
            autoFocus
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditName(workflowName);
              setIsEditingName(true);
            }}
            className="rounded px-2 py-1 text-sm font-semibold text-neutral-100 transition-colors hover:bg-neutral-800"
          >
            {workflowName || t("workflow.untitled")}
          </button>
        )}

        {/* Dirty indicator */}
        {isDirty && (
          <span className="h-2 w-2 rounded-full bg-yellow-400" title={t("workflow.unsaved")} />
        )}
      </div>

      {/* Right section */}
      <div className="flex items-center gap-2">
        {/* Error message */}
        {error && (
          <span className="text-xs text-red-400 max-w-[200px] truncate">
            {error}
          </span>
        )}

        {/* Version selector */}
        <div className="flex items-center gap-1 rounded-lg border border-neutral-700 px-2.5 py-1.5 text-xs text-neutral-400">
          <span>{t("workflow.version")}1</span>
          <ChevronDown className="h-3 w-3" />
        </div>

        {/* Save button */}
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving || !isDirty}
          className={cn(
            'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
            isDirty
              ? 'border-neutral-700 text-neutral-300 hover:bg-neutral-800'
              : 'border-neutral-800 text-neutral-600',
          )}
        >
          {isSaving ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          {isSaving ? t("workflow.saving") : t("workflow.save")}
        </button>

        {/* Run button */}
        <button
          type="button"
          onClick={handleRun}
          disabled={isRunning || isRunningState || !workflowId}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            'bg-indigo-600 text-white hover:bg-indigo-500',
            'disabled:cursor-not-allowed disabled:opacity-50',
          )}
        >
          {isRunning || isRunningState ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent inline-block" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {" "}{isRunning || isRunningState ? t("workflow.running") : t("workflow.run")}
        </button>
      </div>
    </header>
  );
}
