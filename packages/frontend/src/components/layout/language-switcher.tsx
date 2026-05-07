"use client";

import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect } from "react";
import { LANGUAGE_NAMES, type SupportedLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Globe } from "lucide-react";

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const currentLang = (i18n.language?.split("-")[0] ?? "en") as SupportedLanguage;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const switchLanguage = (lang: SupportedLanguage) => {
    i18n.changeLanguage(lang);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
        aria-label="Switch language"
      >
        <Globe className="h-3.5 w-3.5" />
        <span>{LANGUAGE_NAMES[currentLang]}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-28 overflow-hidden rounded-lg border border-neutral-700 bg-neutral-900 shadow-xl">
          {(Object.entries(LANGUAGE_NAMES) as [SupportedLanguage, string][]).map(
            ([lang, label]) => (
              <button
                key={lang}
                type="button"
                onClick={() => switchLanguage(lang)}
                className={cn(
                  "flex w-full items-center px-3 py-2 text-left text-xs transition-colors",
                  lang === currentLang
                    ? "bg-indigo-500/10 text-indigo-400"
                    : "text-neutral-300 hover:bg-neutral-800",
                )}
              >
                {label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
