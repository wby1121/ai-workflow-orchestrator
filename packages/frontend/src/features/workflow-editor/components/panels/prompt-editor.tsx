"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import apiClient from "@/lib/api-client";

// ─── Types ────────────────────────────────────────────────────────────────────

interface PromptTemplate {
  id: string;
  name: string;
  description?: string;
  template: string;
  variables: PromptVariable[];
  category?: string;
}

interface PromptVariable {
  name: string;
  label: string;
  type: "text" | "select" | "number";
  options?: string[];
  defaultValue?: string | number;
  required: boolean;
  description?: string;
}

interface PromptEditorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minRows?: number;
  maxRows?: number;
  /** If true, show the template selector dropdown */
  showTemplateSelector?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function PromptEditor({
  label,
  value,
  onChange,
  placeholder,
  minRows = 3,
  maxRows = 12,
  showTemplateSelector = true,
}: PromptEditorProps) {
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch templates on mount
  useEffect(() => {
    let cancelled = false;
    setIsLoadingTemplates(true);

    apiClient
      .get("/prompt-templates")
      .then((res: unknown) => {
        if (cancelled) return;
        const data = (res as { data?: PromptTemplate[] }).data ?? (res as PromptTemplate[]);
        setTemplates(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        // Templates are optional — silently fail
        if (!cancelled) setTemplates([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTemplates(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Get current template
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  );

  // Auto-fill preview when variable values change
  const filledPreview = useMemo(() => {
    if (!selectedTemplate) return value;
    let result = selectedTemplate.template;
    for (const [varName, varValue] of Object.entries(variableValues)) {
      result = result.replace(
        new RegExp(`\\{\\{\\s*${varName}\\s*\\}\\}`, "g"),
        varValue || `{{${varName}}}`,
      );
    }
    return result;
  }, [selectedTemplate, variableValues]);

  // Apply template fill to the prompt
  const applyTemplate = useCallback(() => {
    if (filledPreview && filledPreview !== selectedTemplate?.template) {
      onChange(filledPreview);
    }
  }, [filledPreview, selectedTemplate, onChange]);

  // Select a template
  const handleSelectTemplate = useCallback(
    (template: PromptTemplate) => {
      setSelectedTemplateId(template.id);
      setVariableValues({});
      setIsDropdownOpen(false);

      // Initialize variable values from defaults
      const defaults: Record<string, string> = {};
      for (const v of template.variables) {
        defaults[v.name] = String(v.defaultValue ?? "");
      }
      setVariableValues(defaults);
    },
    [],
  );

  // Clear template selection
  const handleClearTemplate = useCallback(() => {
    setSelectedTemplateId(null);
    setVariableValues({});
  }, []);

  // All variables filled indicator
  const unfilledVariables = useMemo(() => {
    if (!selectedTemplate) return [];
    return selectedTemplate.variables.filter(
      (v) => v.required && !variableValues[v.name]?.trim(),
    );
  }, [selectedTemplate, variableValues]);

  const hasAllRequired = unfilledVariables.length === 0;

  return (
    <div className="space-y-2">
      {/* Label row */}
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-neutral-400">{label}</label>
        {showTemplateSelector && (
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium text-indigo-400 transition-colors hover:bg-indigo-500/10"
            >
              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
              </svg>
              {selectedTemplate ? "Change Template" : "Template"}
            </button>

            {isDropdownOpen && (
              <div className="absolute right-0 top-full z-50 mt-1 w-64 rounded-lg border border-neutral-700 bg-neutral-900 shadow-xl">
                <div className="border-b border-neutral-800 px-3 py-2">
                  <p className="text-[10px] font-medium text-neutral-400">Prompt Templates</p>
                </div>
                {isLoadingTemplates ? (
                  <div className="flex items-center justify-center p-4">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
                  </div>
                ) : templates.length === 0 ? (
                  <p className="p-3 text-center text-[10px] text-neutral-500">
                    No templates available
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto">
                    {templates.map((template) => (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => handleSelectTemplate(template)}
                        className={`
                          flex w-full items-start gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-neutral-800
                          ${selectedTemplateId === template.id ? "bg-indigo-500/10 text-indigo-300" : "text-neutral-300"}
                        `}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {template.name}
                          </span>
                          {template.description && (
                            <span className="mt-0.5 block truncate text-[10px] text-neutral-500">
                              {template.description}
                            </span>
                          )}
                          {template.category && (
                            <span className="mt-0.5 inline-block rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-500">
                              {template.category}
                            </span>
                          )}
                        </div>
                        {selectedTemplateId === template.id && (
                          <svg className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main textarea */}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={minRows}
        className="w-full resize-y rounded-lg border border-neutral-700 bg-neutral-800 p-3 text-xs leading-relaxed text-neutral-200 outline-none transition-colors placeholder:text-neutral-600 focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/20"
        style={{ minHeight: `${minRows * 1.5}rem`, maxHeight: `${maxRows * 1.5}rem` }}
      />

      {/* Template variable inputs */}
      {selectedTemplate && (
        <div className="space-y-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium text-indigo-400">
              Variables: {selectedTemplate.name}
            </span>
            <button
              type="button"
              onClick={handleClearTemplate}
              className="text-[10px] text-neutral-500 transition-colors hover:text-neutral-300"
            >
              Clear
            </button>
          </div>

          {selectedTemplate.variables.map((variable) => (
            <div key={variable.name} className="space-y-1">
              <div className="flex items-center gap-1">
                <label className="text-[10px] text-neutral-400">
                  {variable.label}
                  {variable.required && (
                    <span className="ml-0.5 text-red-400">*</span>
                  )}
                </label>
                {variable.description && (
                  <span className="text-[9px] text-neutral-600">
                    — {variable.description}
                  </span>
                )}
              </div>
              {variable.type === "select" && variable.options ? (
                <select
                  value={variableValues[variable.name] ?? ""}
                  onChange={(e) =>
                    setVariableValues((prev) => ({
                      ...prev,
                      [variable.name]: e.target.value,
                    }))
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 outline-none"
                >
                  <option value="">Select...</option>
                  {variable.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={variable.type === "number" ? "number" : "text"}
                  value={variableValues[variable.name] ?? ""}
                  onChange={(e) =>
                    setVariableValues((prev) => ({
                      ...prev,
                      [variable.name]: e.target.value,
                    }))
                  }
                  placeholder={variable.label}
                  className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 outline-none placeholder:text-neutral-600"
                />
              )}
            </div>
          ))}

          {/* Auto-fill indicator */}
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1">
              {hasAllRequired ? (
                <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                  <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  All variables filled
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[10px] text-amber-400">
                  <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                  </svg>
                  {unfilledVariables.length} required variable{unfilledVariables.length > 1 ? "s" : ""} unfilled
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={applyTemplate}
              disabled={!hasAllRequired}
              className="rounded bg-indigo-600 px-2 py-1 text-[10px] font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Fill Prompt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
