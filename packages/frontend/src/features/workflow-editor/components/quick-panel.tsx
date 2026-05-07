"use client";

import { useState, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useWorkflowStore } from "../store/workflow-store";
import { useUIStore } from "../store/ui-store";
import { useExecutionStore } from "../store/execution-store";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface PromptVersion {
  id: string;
  prompt: string;
  seed: number;
  steps: number;
  score?: number;
  timestamp: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * Floating quick edit panel that appears on double-clicking a node.
 * Positioned fixed at bottom-right with a w-80 width.
 * Allows rapid iteration on prompt, seed, steps without opening the full
 * properties panel.
 */
export function QuickPanel() {
  const { t } = useTranslation();
  const isOpen = useUIStore((s) => s.isQuickPanelOpen);
  const focusedNodeId = useUIStore((s) => s.focusedNodeId);
  const closeQuickPanel = useUIStore((s) => s.closeQuickPanel);

  const focusedNode = useWorkflowStore((s) =>
    focusedNodeId ? s.nodesMap[focusedNodeId] ?? null : null,
  );
  const updateNodeParams = useWorkflowStore((s) => s.updateNodeParams);

  const nodeExecutionState = useExecutionStore((s) =>
    focusedNodeId ? s.nodeStates[focusedNodeId] ?? null : null,
  );

  // Local edit state
  const [prompt, setPrompt] = useState("");
  const [seed, setSeed] = useState(-1);
  const [steps, setSteps] = useState(30);
  const [promptHistory, setPromptHistory] = useState<PromptVersion[]>([]);

  // Initialize local state when focused node changes
  const nodeParams = focusedNode?.data?.params;
  const nodeId = focusedNodeId;

  // Sync store params into local state when the focused node changes
  const [lastSyncedId, setLastSyncedId] = useState<string | null>(null);
  if (nodeId && nodeId !== lastSyncedId && nodeParams) {
    setPrompt((nodeParams.prompt as string) ?? "");
    setSeed((nodeParams.seed as number) ?? -1);
    setSteps((nodeParams.steps as number) ?? 30);
    setLastSyncedId(nodeId);
  }

  // Current score from execution state
  const currentScore = useMemo(() => {
    return nodeExecutionState?.result
      ? ((nodeExecutionState.result as { score?: number }).score ?? undefined)
      : undefined;
  }, [nodeExecutionState]);

  // Randomize seed
  const randomizeSeed = useCallback(() => {
    const newSeed = Math.floor(Math.random() * 999999999);
    setSeed(newSeed);
  }, []);

  // Regenerate: save current prompt version to history, then apply params
  const handleRegenerate = useCallback(() => {
    if (!focusedNodeId) return;

    // Save to history
    const version: PromptVersion = {
      id: `pv-${Date.now()}`,
      prompt,
      seed,
      steps,
      score: currentScore,
      timestamp: new Date().toISOString(),
    };
    setPromptHistory((prev) => [version, ...prev].slice(0, 5)); // keep last 5

    // Apply params to store
    updateNodeParams(focusedNodeId, { prompt, seed, steps });
  }, [focusedNodeId, prompt, seed, steps, currentScore, updateNodeParams]);

  // Rollback to a previous version
  const handleRollback = useCallback(
    (version: PromptVersion) => {
      setPrompt(version.prompt);
      setSeed(version.seed);
      setSteps(version.steps);
    },
    [],
  );

  // Close and apply
  const handleClose = useCallback(() => {
    // Save current state before closing
    if (focusedNodeId) {
      updateNodeParams(focusedNodeId, { prompt, seed, steps });
    }
    closeQuickPanel();
  }, [focusedNodeId, prompt, seed, steps, updateNodeParams, closeQuickPanel]);

  if (!isOpen || !focusedNode) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 w-80 rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-neutral-200">
            {focusedNode.data.label}
          </h3>
          <p className="truncate text-[10px] text-neutral-500">
            {focusedNode.data.type.replace(/_/g, " ")}
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="ml-2 rounded-lg p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
          aria-label={t("common.close")}
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Body */}
      <div className="space-y-3 p-4">
        {/* Score indicator */}
        {currentScore !== undefined && (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2">
            <svg className="h-4 w-4 text-emerald-400" fill="currentColor" viewBox="0 0 20 20">
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
            <div>
              <span className="text-xs font-medium text-emerald-300">
                {t("editor.quickPanel.score")}: {currentScore.toFixed(2)}
              </span>
              <span className="ml-2 text-[10px] text-emerald-500">/ 1.0</span>
            </div>
          </div>
        )}

        {/* Prompt */}
        <div className="space-y-1">
          <label className="text-[10px] font-medium text-neutral-400">{t("editor.quickPanel.prompt")}</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-lg border border-neutral-700 bg-neutral-800 p-2.5 text-xs leading-relaxed text-neutral-200 outline-none transition-colors placeholder:text-neutral-600 focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/20"
            placeholder={t("editor.quickPanel.prompt")}
          />
        </div>

        {/* Seed + Steps row */}
        <div className="flex gap-2">
          <div className="flex-1 space-y-1">
            <label className="text-[10px] font-medium text-neutral-400">{t("editor.quickPanel.seed")}</label>
            <div className="flex gap-1">
              <input
                type="number"
                min={-1}
                max={999999999}
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-xs text-neutral-200 outline-none transition-colors focus:border-indigo-500/50"
                placeholder="-1"
              />
              <button
                type="button"
                onClick={randomizeSeed}
                className="rounded-lg border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-neutral-400 transition-colors hover:bg-neutral-700 hover:text-neutral-200"
                aria-label={t("editor.quickPanel.randomize")}
                title={t("editor.quickPanel.randomize")}
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              </button>
            </div>
          </div>

          <div className="w-20 space-y-1">
            <label className="text-[10px] font-medium text-neutral-400">{t("editor.quickPanel.steps")}</label>
            <input
              type="number"
              min={1}
              max={150}
              value={steps}
              onChange={(e) => setSteps(Number(e.target.value))}
              className="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-xs text-neutral-200 outline-none transition-colors focus:border-indigo-500/50"
            />
          </div>
        </div>

        {/* Regenerate button */}
        <button
          type="button"
          onClick={handleRegenerate}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
        >
          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          {t("editor.quickPanel.regenerate")}
        </button>
      </div>

      {/* Prompt Version History */}
      {promptHistory.length > 0 && (
        <div className="border-t border-neutral-800">
          <div className="px-4 py-2">
            <span className="text-[10px] font-medium text-neutral-400">
              {t("editor.quickPanel.recentVersions")}
            </span>
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto px-4 pb-3">
            {promptHistory.map((version, index) => (
              <div
                key={version.id}
                className={cn(
                  "group flex items-start gap-2 rounded-lg p-2 transition-colors hover:bg-neutral-800",
                  index === 0 && "bg-indigo-500/5",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-medium text-neutral-500">
                      v{promptHistory.length - index}
                    </span>
                    {version.score !== undefined && (
                      <span className="text-[9px] text-emerald-500">
                        {version.score.toFixed(2)}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[10px] text-neutral-400">
                    {version.prompt}
                  </p>
                  <p className="mt-0.5 text-[9px] text-neutral-600">
                    seed: {version.seed} | steps: {version.steps}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRollback(version)}
                  className="shrink-0 rounded px-1.5 py-1 text-[9px] font-medium text-indigo-400 opacity-0 transition-opacity hover:bg-indigo-500/10 group-hover:opacity-100"
                  title={t("editor.quickPanel.rollback")}
                >
                  {t("editor.quickPanel.rollback")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
