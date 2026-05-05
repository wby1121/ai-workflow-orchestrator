"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import apiClient from "@/lib/api-client";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  type: string;
  capabilities: {
    ipAdapter?: boolean;
    controlNet?: boolean;
    supportsSeed?: boolean;
    maxResolution?: string;
    [key: string]: unknown;
  };
  description?: string;
}

interface ModelSelectorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Filter model types shown (e.g. "image_gen", "video_gen", "text") */
  allowedTypes?: string[];
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ModelSelector({
  label,
  value,
  onChange,
  allowedTypes,
}: ModelSelectorProps) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch models
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);

    apiClient
      .get("/models")
      .then((res: unknown) => {
        if (cancelled) return;
        const data = (res as { data?: ModelInfo[] }).data ?? (res as ModelInfo[]);
        setModels(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        // Fall back to built-in model list if API unavailable
        if (!cancelled) {
          setModels(FALLBACK_MODELS);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery("");
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Filter & group models
  const filteredModels = useMemo(() => {
    let filtered = models;

    if (allowedTypes && allowedTypes.length > 0) {
      filtered = filtered.filter((m) => allowedTypes!.includes(m.type));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.provider.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q),
      );
    }

    // Group by provider
    const groups: Record<string, ModelInfo[]> = {};
    for (const model of filtered) {
      if (!groups[model.provider]) {
        groups[model.provider] = [];
      }
      groups[model.provider].push(model);
    }

    return groups;
  }, [models, allowedTypes, searchQuery]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === value || m.name === value),
    [models, value],
  );

  const handleSelect = useCallback(
    (model: ModelInfo) => {
      onChange(model.id);
      setIsOpen(false);
      setSearchQuery("");
    },
    [onChange],
  );

  return (
    <div className="space-y-1" ref={dropdownRef}>
      <label className="text-xs font-medium text-neutral-400">{label}</label>

      {/* Trigger button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-200 transition-colors hover:border-neutral-600"
      >
        {isLoading ? (
          <span className="text-neutral-500">Loading models...</span>
        ) : selectedModel ? (
          <div className="flex items-center gap-2">
            <span className="font-medium">{selectedModel.name}</span>
            <span className="text-[10px] text-neutral-500">
              {selectedModel.provider}
            </span>
          </div>
        ) : (
          <span className="text-neutral-500">
            {value || "Select a model..."}
          </span>
        )}
        <svg
          className={`h-3.5 w-3.5 text-neutral-500 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div className="absolute z-50 mt-1 w-72 rounded-lg border border-neutral-700 bg-neutral-900 shadow-xl">
          {/* Search */}
          <div className="border-b border-neutral-800 p-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search models..."
              className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 outline-none placeholder:text-neutral-600"
              autoFocus
            />
          </div>

          {/* Groups */}
          <div className="max-h-64 overflow-y-auto">
            {Object.keys(filteredModels).length === 0 ? (
              <div className="p-4 text-center text-[10px] text-neutral-500">
                {searchQuery
                  ? "No models match your search"
                  : "No models available"}
              </div>
            ) : (
              Object.entries(filteredModels).map(([provider, providerModels]) => (
                <div key={provider}>
                  <div className="sticky top-0 bg-neutral-900 px-3 py-1.5">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                      {provider}
                    </span>
                  </div>
                  {providerModels.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => handleSelect(model)}
                      className={`
                        flex w-full items-start gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-neutral-800
                        ${value === model.id ? "bg-indigo-500/10" : ""}
                      `}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`truncate font-medium ${
                              value === model.id
                                ? "text-indigo-300"
                                : "text-neutral-200"
                            }`}
                          >
                            {model.name}
                          </span>
                          {value === model.id && (
                            <svg
                              className="h-3 w-3 shrink-0 text-indigo-400"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M5 13l4 4L19 7"
                              />
                            </svg>
                          )}
                        </div>
                        {model.description && (
                          <p className="mt-0.5 truncate text-[10px] text-neutral-500">
                            {model.description}
                          </p>
                        )}
                        {/* Capability badges */}
                        <div className="mt-1 flex flex-wrap gap-1">
                          <CapabilityBadge
                            label="IP-Adapter"
                            supported={model.capabilities.ipAdapter}
                          />
                          <CapabilityBadge
                            label="ControlNet"
                            supported={model.capabilities.controlNet}
                          />
                          <CapabilityBadge
                            label="Seed"
                            supported={model.capabilities.supportsSeed}
                          />
                          {model.capabilities.maxResolution && (
                            <span className="rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-500">
                              {model.capabilities.maxResolution}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Capability Badge ─────────────────────────────────────────────────────────

function CapabilityBadge({
  label,
  supported,
}: {
  label: string;
  supported?: boolean;
}) {
  if (supported === undefined) return null;

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-medium ${
        supported
          ? "bg-emerald-500/10 text-emerald-400"
          : "bg-neutral-800 text-neutral-600"
      }`}
    >
      {supported ? (
        <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
          <path
            fillRule="evenodd"
            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20">
          <path
            fillRule="evenodd"
            d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
            clipRule="evenodd"
          />
        </svg>
      )}
      {label}
    </span>
  );
}

// ─── Fallback Models (used when API is unavailable) ──────────────────────────

const FALLBACK_MODELS: ModelInfo[] = [
  // Image Generation
  {
    id: "stable-diffusion-xl",
    name: "Stable Diffusion XL",
    provider: "Stability AI",
    type: "image_gen",
    capabilities: { ipAdapter: true, controlNet: true, supportsSeed: true, maxResolution: "1024x1024" },
    description: "High-quality text-to-image generation",
  },
  {
    id: "stable-diffusion-3.5",
    name: "Stable Diffusion 3.5",
    provider: "Stability AI",
    type: "image_gen",
    capabilities: { ipAdapter: true, controlNet: true, supportsSeed: true, maxResolution: "1024x1024" },
    description: "Latest generation with improved prompt adherence",
  },
  {
    id: "flux-pro",
    name: "Flux Pro",
    provider: "Black Forest Labs",
    type: "image_gen",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: true, maxResolution: "1024x1024" },
    description: "Fast, high-quality generation",
  },
  {
    id: "dall-e-3",
    name: "DALL-E 3",
    provider: "OpenAI",
    type: "image_gen",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: false, maxResolution: "1792x1024" },
    description: "OpenAI's latest image generation model",
  },

  // Video Generation
  {
    id: "stable-video-diffusion",
    name: "Stable Video Diffusion",
    provider: "Stability AI",
    type: "video_gen",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: true, maxResolution: "1024x576" },
    description: "Image-to-video generation",
  },
  {
    id: "runway-gen-3",
    name: "Gen-3 Alpha",
    provider: "RunwayML",
    type: "video_gen",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: true, maxResolution: "1280x720" },
    description: "High-quality text/video-to-video",
  },
  {
    id: "pika-2.0",
    name: "Pika 2.0",
    provider: "Pika Labs",
    type: "video_gen",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: false, maxResolution: "1088x608" },
    description: "Creative video generation",
  },

  // Text / LLM
  {
    id: "gpt-4o",
    name: "GPT-4o",
    provider: "OpenAI",
    type: "text",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: false },
    description: "Multimodal LLM for script & scene generation",
  },
  {
    id: "claude-3.5-sonnet",
    name: "Claude 3.5 Sonnet",
    provider: "Anthropic",
    type: "text",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: false },
    description: "High-quality creative writing",
  },
  {
    id: "gemini-1.5-pro",
    name: "Gemini 1.5 Pro",
    provider: "Google",
    type: "text",
    capabilities: { ipAdapter: false, controlNet: false, supportsSeed: false },
    description: "Long-context multimodal model",
  },
];
