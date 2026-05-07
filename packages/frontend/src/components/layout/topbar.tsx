"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import { Fragment } from "react";
import { LanguageSwitcher } from "./language-switcher";

function buildBreadcrumbs(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const crumbs: { href: string; label: string }[] = [];
  let accumulated = "";

  for (const seg of segments) {
    accumulated += `/${seg}`;
    // Decode URL segments and capitalize first letter
    const label = decodeURIComponent(seg)
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    crumbs.push({ href: accumulated, label });
  }

  return crumbs;
}

interface TopbarProps {
  children?: React.ReactNode;
}

export default function Topbar({ children }: TopbarProps) {
  const pathname = usePathname();
  const crumbs = buildBreadcrumbs(pathname);

  return (
    <header className="flex h-14 items-center justify-between border-b border-neutral-800 bg-neutral-900/50 px-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 text-sm text-neutral-400">
        <Link
          href="/projects"
          className="transition-colors hover:text-neutral-200"
        >
          <Home className="h-4 w-4" />
        </Link>
        {crumbs.slice(1).map((crumb, index) => (
          <Fragment key={crumb.href}>
            <ChevronRight className="h-3.5 w-3.5 text-neutral-600" />
            {index < crumbs.slice(1).length - 1 ? (
              <Link
                href={crumb.href}
                className="transition-colors hover:text-neutral-200"
              >
                {crumb.label}
              </Link>
            ) : (
              <span className="text-neutral-200">{crumb.label}</span>
            )}
          </Fragment>
        ))}
      </nav>

      {/* Language switcher + optional right-side actions */}
      <div className="flex items-center gap-3">
        <LanguageSwitcher />
        {children}
      </div>
    </header>
  );
}
