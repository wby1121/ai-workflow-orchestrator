"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { LANGUAGE_NAMES, type SupportedLanguage } from "@/lib/i18n";
import {
  Film,
  FolderKanban,
  Image,
  Settings,
  Languages,
} from "lucide-react";

export default function Sidebar() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const navItems = [
    { href: "/projects", label: t("nav.projects"), icon: FolderKanban },
    { href: "/assets", label: t("nav.assets"), icon: Image },
  ];

  return (
    <aside className="flex h-full w-60 flex-col border-r border-neutral-800 bg-neutral-950">
      {/* Logo */}
      <div className="flex h-14 items-center gap-2 border-b border-neutral-800 px-5">
        <Film className="h-6 w-6 text-indigo-400" />
        <span className="text-lg font-bold tracking-tight text-neutral-100">
          CineFlow
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-4">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-neutral-800 text-neutral-100"
                  : "text-neutral-400 hover:bg-neutral-800/50 hover:text-neutral-200",
              )}
            >
              <item.icon className="h-5 w-5 shrink-0" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Bottom: Settings + Language */}
      <div className="border-t border-neutral-800 px-3 py-3 space-y-1">
        {/* Language toggle */}
        <LanguageToggle />

        {/* Settings (placeholder) */}
        <div className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-neutral-600">
          <Settings className="h-5 w-5 shrink-0 opacity-50" />
          Settings
        </div>
      </div>
    </aside>
  );
}

// ─── Language Toggle ──────────────────────────────────────────────────────────

function LanguageToggle() {
  const { i18n } = useTranslation();
  const currentLang = (i18n.language?.split("-")[0] ?? "en") as SupportedLanguage;
  const nextLang: SupportedLanguage = currentLang === "zh" ? "en" : "zh";

  return (
    <button
      type="button"
      onClick={() => i18n.changeLanguage(nextLang)}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-neutral-400 transition-colors hover:bg-neutral-800/50 hover:text-neutral-200"
    >
      <Languages className="h-5 w-5 shrink-0" />
      {LANGUAGE_NAMES[currentLang]}
    </button>
  );
}
