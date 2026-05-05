"use client";

import { useCallback } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

type ConsistencyStrategy = "strict" | "balanced" | "loose";

interface ConsistencyPanelProps {
  params: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}

// ─── Strategy Options ─────────────────────────────────────────────────────────

const STRATEGY_OPTIONS: {
  value: ConsistencyStrategy;
  label: string;
  description: string;
}[] = [
  {
    value: "strict",
    label: "Strict",
    description: "Maximum consistency across all shots. Use IP-Adapter + ControlNet.",
  },
  {
    value: "balanced",
    label: "Balanced",
    description: "Good consistency with moderate creative freedom.",
  },
  {
    value: "loose",
    label: "Loose",
    description: "Minimal constraints for maximum creative variation.",
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export function ConsistencyPanel({ params, onChange }: ConsistencyPanelProps) {
  const strategy = (params.strategy as ConsistencyStrategy) ?? "balanced";
  const ipAdapterWeight = (params.ipAdapterWeight as number) ?? 0.6;
  const controlNetStrength = (params.controlNetStrength as number) ?? 0.5;
  const styleLockTemplate = (params.styleLockTemplate as string) ?? "";
  const autoCorrect = (params.autoCorrect as boolean) ?? true;

  const handleStrategyChange = useCallback(
    (newStrategy: ConsistencyStrategy) => {
      onChange("strategy", newStrategy);

      // Auto-set weights based on strategy
      switch (newStrategy) {
        case "strict":
          onChange("ipAdapterWeight", 0.85);
          onChange("controlNetStrength", 0.8);
          break;
        case "balanced":
          onChange("ipAdapterWeight", 0.6);
          onChange("controlNetStrength", 0.5);
          break;
        case "loose":
          onChange("ipAdapterWeight", 0.3);
          onChange("controlNetStrength", 0.2);
          break;
      }
    },
    [onChange],
  );

  return (
    <div className="space-y-4">
      <div className="mb-2">
        <h4 className="text-xs font-semibold text-neutral-300">Consistency</h4>
        <p className="text-[10px] text-neutral-500">
          Control cross-shot visual consistency
        </p>
      </div>

      {/* Strategy Selector */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-neutral-400">Strategy</label>
        <div className="grid grid-cols-3 gap-1.5">
          {STRATEGY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleStrategyChange(opt.value)}
              className={`
                rounded-lg border px-2 py-2 text-left transition-colors
                ${
                  strategy === opt.value
                    ? "border-indigo-500/50 bg-indigo-500/10"
                    : "border-neutral-700 bg-neutral-800 hover:border-neutral-600"
                }
              `}
            >
              <div
                className={`text-xs font-medium ${
                  strategy === opt.value ? "text-indigo-300" : "text-neutral-300"
                }`}
              >
                {opt.label}
              </div>
              <div className="mt-0.5 text-[9px] leading-tight text-neutral-500">
                {opt.description}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Sliders divider */}
      <div className="border-t border-neutral-800" />

      {/* Character Lock */}
      <Section title="Character Lock" icon="face">
        <p className="text-[10px] text-neutral-500">
          Maintain character facial consistency across shots using IP-Adapter face
          embeddings.
        </p>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-neutral-400">IP-Adapter Weight</span>
            <span className="text-[10px] tabular-nums text-neutral-500">
              {ipAdapterWeight.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1.0}
            step={0.05}
            value={ipAdapterWeight}
            onChange={(e) => onChange("ipAdapterWeight", Number(e.target.value))}
            className="w-full accent-indigo-500"
          />
          <div className="flex justify-between text-[9px] text-neutral-600">
            <span>Low</span>
            <span>High</span>
          </div>
        </div>
      </Section>

      {/* Scene Lock */}
      <Section title="Scene Lock" icon="scene">
        <p className="text-[10px] text-neutral-500">
          Preserve scene composition and layout using ControlNet conditioning.
        </p>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-neutral-400">
              ControlNet Strength
            </span>
            <span className="text-[10px] tabular-nums text-neutral-500">
              {controlNetStrength.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1.0}
            step={0.05}
            value={controlNetStrength}
            onChange={(e) => onChange("controlNetStrength", Number(e.target.value))}
            className="w-full accent-indigo-500"
          />
          <div className="flex justify-between text-[9px] text-neutral-600">
            <span>Low</span>
            <span>High</span>
          </div>
        </div>
      </Section>

      {/* Style Lock */}
      <Section title="Style Lock" icon="style">
        <p className="text-[10px] text-neutral-500">
          Lock the visual style (color palette, lighting, texture) across all shots.
        </p>
        <div className="space-y-1">
          <label className="text-[10px] text-neutral-400">Style Template</label>
          <div className="flex gap-1.5">
            {["Cinematic", "Anime", "Noir", "Fantasy", "Retro"].map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => onChange("styleLockTemplate", tpl)}
                className={`
                  rounded px-2 py-1 text-[10px] font-medium transition-colors
                  ${
                    styleLockTemplate === tpl
                      ? "bg-indigo-500/20 text-indigo-300"
                      : "bg-neutral-800 text-neutral-400 hover:bg-neutral-700"
                  }
                `}
              >
                {tpl}
              </button>
            ))}
          </div>
        </div>
      </Section>

      {/* Auto-correct Toggle */}
      <div className="flex items-center justify-between rounded-lg border border-neutral-700 bg-neutral-800/50 px-3 py-2">
        <div>
          <span className="text-xs font-medium text-neutral-300">
            Auto-correct
          </span>
          <p className="text-[10px] text-neutral-500">
            Automatically fix consistency violations
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange("autoCorrect", !autoCorrect)}
          className={`
            relative h-5 w-9 rounded-full transition-colors
            ${autoCorrect ? "bg-indigo-500" : "bg-neutral-700"}
          `}
          aria-label={`Toggle auto-correct: ${autoCorrect ? "on" : "off"}`}
        >
          <span
            className={`
              absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform
              ${autoCorrect ? "translate-x-4" : "translate-x-0"}
            `}
          />
        </button>
      </div>
    </div>
  );
}

// ─── Section Sub-component ────────────────────────────────────────────────────

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: "face" | "scene" | "style";
  children: React.ReactNode;
}) {
  const iconPath = {
    face: (
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.5}
          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
        />
      </svg>
    ),
    scene: (
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.5}
          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
        />
      </svg>
    ),
    style: (
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.5}
          d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"
        />
      </svg>
    ),
  };

  return (
    <div className="space-y-2 rounded-lg border border-neutral-700 bg-neutral-800/30 p-3">
      <div className="flex items-center gap-1.5">
        <span className="text-neutral-400">{iconPath[icon]}</span>
        <span className="text-xs font-medium text-neutral-300">{title}</span>
      </div>
      {children}
    </div>
  );
}
