"use client";

import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { WorkflowNodeType } from "../../types/nodes";
import { useWorkflowStore } from "../../store/workflow-store";
import { useUIStore } from "../../store/ui-store";
import { PromptEditor } from "./prompt-editor";
import { ModelSelector } from "./model-selector";
import { ConsistencyPanel } from "./consistency-panel";
import { cn } from "@/lib/utils";

// ─── Image Gen Fields ─────────────────────────────────────────────────────────

function ImageGenFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />

      <PromptEditor
        label={t("editor.properties.negativePrompt")}
        value={(params.negativePrompt as string) ?? ""}
        onChange={(val) => onChange("negativePrompt", val)}
        placeholder={t("editor.properties.negativePrompt")}
      />

      <ModelSelector
        label={t("editor.properties.model")}
        value={(params.model as string) ?? "stable-diffusion-xl"}
        onChange={(val) => onChange("model", val)}
        allowedTypes={["image_gen"]}
      />

      <div className="grid grid-cols-2 gap-3">
        <RangeField
          label={t("editor.properties.steps")}
          value={(params.steps as number) ?? 30}
          min={10}
          max={100}
          step={1}
          onChange={(val) => onChange("steps", val)}
        />
        <RangeField
          label={t("editor.properties.guidanceScale")}
          value={(params.guidanceScale as number) ?? 7.5}
          min={1}
          max={20}
          step={0.5}
          onChange={(val) => onChange("guidanceScale", val)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label={t("editor.properties.width")}
          value={(params.width as number) ?? 1024}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("width", val)}
        />
        <NumberField
          label={t("editor.properties.height")}
          value={(params.height as number) ?? 1024}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("height", val)}
        />
      </div>

      <NumberField
        label={t("editor.properties.seed")}
        value={(params.seed as number) ?? -1}
        min={-1}
        max={999999999}
        step={1}
        onChange={(val) => onChange("seed", val)}
        hint={t("editor.properties.hintRandom")}
      />

      <IPAdapterField
        weight={(params.ipAdapterWeight as number) ?? 0.6}
        onChange={(val) => onChange("ipAdapterWeight", val)}
      />
    </div>
  );
}

// ─── Video Gen Fields ─────────────────────────────────────────────────────────

function VideoGenFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />

      <ModelSelector
        label={t("editor.properties.model")}
        value={(params.model as string) ?? "stable-video-diffusion"}
        onChange={(val) => onChange("model", val)}
        allowedTypes={["video_gen"]}
      />

      <RangeField
        label={t("editor.properties.duration")}
        value={(params.framesPerClip as number) ?? 25}
        min={8}
        max={120}
        step={1}
        onChange={(val) => onChange("framesPerClip", val)}
      />

      <RangeField
        label={t("editor.properties.motion")}
        value={(params.motionStrength as number) ?? 0.5}
        min={0}
        max={1.0}
        step={0.05}
        onChange={(val) => onChange("motionStrength", val)}
      />

      <div className="grid grid-cols-2 gap-3">
        <RangeField
          label={t("editor.properties.fps")}
          value={(params.fps as number) ?? 24}
          min={8}
          max={60}
          step={1}
          onChange={(val) => onChange("fps", val)}
        />
        <RangeField
          label={t("editor.properties.steps")}
          value={(params.steps as number) ?? 30}
          min={10}
          max={100}
          step={1}
          onChange={(val) => onChange("steps", val)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label={t("editor.properties.width")}
          value={(params.width as number) ?? 1024}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("width", val)}
        />
        <NumberField
          label={t("editor.properties.height")}
          value={(params.height as number) ?? 576}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("height", val)}
        />
      </div>

      <NumberField
        label={t("editor.properties.seed")}
        value={(params.seed as number) ?? -1}
        min={-1}
        max={999999999}
        step={1}
        onChange={(val) => onChange("seed", val)}
        hint={t("editor.properties.hintRandom")}
      />
    </div>
  );
}

// ─── Script Fields ────────────────────────────────────────────────────────────

function ScriptFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  const shots = Array.isArray(params.shots) ? params.shots as Array<{ name: string; description: string }> : [];

  const addShot = useCallback(() => {
    const updated = [...shots, { name: `Shot ${shots.length + 1}`, description: "" }];
    onChange("shots", updated);
  }, [shots, onChange]);

  const removeShot = useCallback(
    (index: number) => {
      const updated = shots.filter((_, i) => i !== index);
      onChange("shots", updated);
    },
    [shots, onChange],
  );

  const updateShot = useCallback(
    (index: number, field: "name" | "description", value: string) => {
      const updated = shots.map((shot, i) =>
        i === index ? { ...shot, [field]: value } : shot,
      );
      onChange("shots", updated);
    },
    [shots, onChange],
  );

  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />

      <ModelSelector
        label={t("editor.properties.model")}
        value={(params.model as string) ?? "gpt-4o"}
        onChange={(val) => onChange("model", val)}
        allowedTypes={["text"]}
      />

      <RangeField
        label={t("editor.properties.temperature")}
        value={(params.temperature as number) ?? 0.7}
        min={0}
        max={2.0}
        step={0.1}
        onChange={(val) => onChange("temperature", val)}
      />

      <NumberField
        label={t("editor.properties.maxTokens")}
        value={(params.maxTokens as number) ?? 4096}
        min={256}
        max={16384}
        step={256}
        onChange={(val) => onChange("maxTokens", val)}
      />

      {/* Shots List Editor */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-neutral-400">{t("editor.properties.shots")}</span>
          <button
            type="button"
            onClick={addShot}
            className="rounded px-2 py-0.5 text-xs font-medium text-indigo-400 transition-colors hover:bg-indigo-500/10"
          >
            + {t("editor.properties.addShot")}
          </button>
        </div>
        {shots.length === 0 && (
          <p className="text-xs text-neutral-500 italic">
            {t("editor.properties.noShots")}
          </p>
        )}
        <div className="max-h-60 space-y-2 overflow-y-auto">
          {shots.map((shot, index) => (
            <div
              key={index}
              className="rounded-lg border border-neutral-700 bg-neutral-800/50 p-2"
            >
              <div className="mb-1 flex items-center justify-between">
                <input
                  type="text"
                  value={shot.name}
                  onChange={(e) => updateShot(index, "name", e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-neutral-200 outline-none placeholder:text-neutral-500"
                  placeholder={t("editor.properties.shotName")}
                />
                <button
                  type="button"
                  onClick={() => removeShot(index)}
                  className="ml-1 shrink-0 rounded p-0.5 text-neutral-500 transition-colors hover:bg-neutral-700 hover:text-red-400"
                  aria-label={t("common.delete")}
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <textarea
                value={shot.description}
                onChange={(e) => updateShot(index, "description", e.target.value)}
                className="w-full resize-none rounded bg-neutral-900 p-1.5 text-xs text-neutral-300 outline-none placeholder:text-neutral-600"
                rows={2}
                placeholder={t("editor.properties.shotDesc")}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Scene / Storyboard Fields ────────────────────────────────────────────────

function SceneFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />
      <ModelSelector
        label={t("editor.properties.model")}
        value={(params.model as string) ?? "gpt-4o"}
        onChange={(val) => onChange("model", val)}
        allowedTypes={["text"]}
      />
      <RangeField
        label={t("editor.properties.temperature")}
        value={(params.temperature as number) ?? 0.3}
        min={0}
        max={2.0}
        step={0.1}
        onChange={(val) => onChange("temperature", val)}
      />
    </div>
  );
}

function StoryboardFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label={t("editor.properties.width")}
          value={(params.width as number) ?? 1024}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("width", val)}
        />
        <NumberField
          label={t("editor.properties.height")}
          value={(params.height as number) ?? 768}
          min={256}
          max={2048}
          step={64}
          onChange={(val) => onChange("height", val)}
        />
      </div>
      <NumberField
        label={t("editor.properties.steps")}
        value={(params.framesPerScene as number) ?? 3}
        min={1}
        max={20}
        step={1}
        onChange={(val) => onChange("framesPerScene", val)}
      />
    </div>
  );
}

function CharacterFields({
  params,
  onChange,
}: {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PromptEditor
        label={t("editor.properties.prompt")}
        value={(params.prompt as string) ?? ""}
        onChange={(val) => onChange("prompt", val)}
        placeholder={t("editor.properties.prompt")}
      />
      <ModelSelector
        label={t("editor.properties.model")}
        value={(params.model as string) ?? "gpt-4o"}
        onChange={(val) => onChange("model", val)}
        allowedTypes={["text"]}
      />
      <RangeField
        label={t("editor.properties.temperature")}
        value={(params.temperature as number) ?? 0.5}
        min={0}
        max={2.0}
        step={0.1}
        onChange={(val) => onChange("temperature", val)}
      />
    </div>
  );
}

// ─── Reusable Field Components ────────────────────────────────────────────────

function RangeField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-neutral-400">{label}</label>
        <span className="text-xs tabular-nums text-neutral-500">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-500"
      />
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-neutral-400">{label}</label>
        {hint && <span className="text-[10px] text-neutral-600">{hint}</span>}
      </div>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 outline-none transition-colors focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/20"
      />
    </div>
  );
}

function IPAdapterField({
  weight,
  onChange,
}: {
  weight: number;
  onChange: (val: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 rounded-lg border border-neutral-700 bg-neutral-800/30 p-3">
      <div className="flex items-center gap-2">
        <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-400">
          IP-Adapter
        </span>
        <span className="text-xs text-neutral-400">{t("editor.properties.weight")}</span>
      </div>
      <input
        type="range"
        min={0}
        max={1.0}
        step={0.05}
        value={weight}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-500"
      />
      <div className="flex justify-between text-[10px] text-neutral-600">
        <span>0 (none)</span>
        <span>{weight.toFixed(2)}</span>
        <span>1 (full)</span>
      </div>
    </div>
  );
}

// ─── Body: Schema-driven node type renderer ───────────────────────────────────

const NODE_TYPE_PANELS: Record<
  string,
  React.FC<{
    params: Record<string, unknown>;
    onChange: (key: string, value: unknown) => void;
  }>
> = {
  [WorkflowNodeType.IMAGE_GEN]: ImageGenFields,
  [WorkflowNodeType.VIDEO_GEN]: VideoGenFields,
  [WorkflowNodeType.SCRIPT]: ScriptFields,
  [WorkflowNodeType.SCENE]: SceneFields,
  [WorkflowNodeType.STORYBOARD]: StoryboardFields,
  [WorkflowNodeType.CHARACTER]: CharacterFields,
};

// ─── Main Component ───────────────────────────────────────────────────────────

interface PropertiesPanelProps {
  className?: string;
}

export function PropertiesPanel({ className }: PropertiesPanelProps) {
  const selectedNode = useWorkflowStore((s) => {
    if (!s.selectedNodeId) return null;
    return s.nodesMap[s.selectedNodeId] ?? null;
  });

  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const updateNodeParams = useWorkflowStore((s) => s.updateNodeParams);
  const setSelectedNode = useWorkflowStore((s) => s.setSelectedNode);
  const setActiveRightPanel = useUIStore((s) => s.setActiveRightPanel);

  // Close handler: deselects the node and closes the panel
  const handleClose = useCallback(() => {
    setSelectedNode(null);
    setActiveRightPanel(null);
  }, [setSelectedNode, setActiveRightPanel]);

  const nodeData = selectedNode?.data;

  const handleChange = useCallback(
    (key: string, value: unknown) => {
      if (!selectedNode) return;
      updateNodeParams(selectedNode.id, { [key]: value });
    },
    [selectedNode, updateNodeParams],
  );

  const PanelComponent = nodeData ? NODE_TYPE_PANELS[nodeData.type] : null;

  // Don't render anything when no node is selected
  if (!selectedNodeId) return null;

  if (!selectedNode || !nodeData) {
    return (
      <div className={cn("flex h-full flex-col", className)}>
        <PanelHeader title="Properties" onClose={handleClose} />
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="text-center text-xs text-neutral-500">
            Select a node to edit its properties
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <PanelHeader
        title={nodeData.label || nodeData.type}
        subtitle={nodeData.type}
        onClose={handleClose}
      />

      <div className="flex-1 overflow-y-auto p-4">
        {PanelComponent ? (
          <PanelComponent params={nodeData.params ?? {}} onChange={handleChange} />
        ) : (
          <p className="text-xs text-neutral-500">
            No properties editor available for node type "{nodeData.type}".
          </p>
        )}

        {/* Consistency sub-panel for gen nodes */}
        {(nodeData.type === WorkflowNodeType.IMAGE_GEN ||
          nodeData.type === WorkflowNodeType.VIDEO_GEN) && (
          <div className="mt-6 border-t border-neutral-800 pt-4">
            <ConsistencyPanel
              params={
                (nodeData.params?.consistencyParams as Record<string, unknown>) ??
                {}
              }
              onChange={(key, val) =>
                handleChange("consistencyParams", {
                  ...((nodeData.params?.consistencyParams as Record<string, unknown>) ?? {}),
                  [key]: val,
                })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Header Sub-component ─────────────────────────────────────────────────────

function PanelHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between border-b border-neutral-800 p-4">
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-semibold text-neutral-200">
          {title}
        </h3>
        {subtitle && (
          <p className="truncate text-[10px] text-neutral-500">{subtitle}</p>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="ml-2 rounded-lg p-1 text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
        aria-label={t("common.close")}
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
