"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import apiClient from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Plus, FolderKanban, Sparkles } from "lucide-react";
import Topbar from "@/components/layout/topbar";

interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export default function ProjectsPage() {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await apiClient.get("/projects")) as { success: boolean; data: Project[] };
      setProjects(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("project.failedToLoad"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = (await apiClient.post("/projects", {
        name: newName.trim(),
        description: newDesc.trim(),
      })) as { success: boolean; data: Project };
      const project = res.data;
      setProjects((prev) => [project, ...prev]);
      setShowForm(false);
      setNewName("");
      setNewDesc("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("project.failedToCreate"),
      );
    } finally {
      setCreating(false);
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      return new Date(dateStr).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="flex h-full flex-col">
      <Topbar>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          {t("project.newProject")}
        </button>
      </Topbar>

      {/* Create form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="border-b border-neutral-800 bg-neutral-900/30 px-6 py-4"
        >
          <div className="mx-auto max-w-2xl space-y-3">
            <input
              type="text"
              placeholder={t("project.namePlaceholder")}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
              required
              className="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-sm text-neutral-100 placeholder-neutral-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <textarea
              placeholder={t("project.descPlaceholder")}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-sm text-neutral-100 placeholder-neutral-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className={cn(
                  "rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors",
                  creating || !newName.trim()
                    ? "cursor-not-allowed bg-neutral-700 text-neutral-400"
                    : "bg-indigo-600 hover:bg-indigo-500",
                )}
              >
                {creating ? t("project.creating") : t("common.save")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setNewName("");
                  setNewDesc("");
                }}
                className="rounded-lg px-4 py-2 text-sm font-medium text-neutral-400 transition-colors hover:text-neutral-200"
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Error banner */}
      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-400">
          {error}
          <button
            type="button"
            onClick={fetchProjects}
            className="ml-2 underline hover:text-red-300"
          >
            {t("common.retry")}
          </button>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        {loading ? (
          <div className="flex h-full items-center justify-center text-neutral-500">
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
              <span className="text-sm">{t("common.loading")}</span>
            </div>
          </div>
        ) : projects.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="flex flex-col items-center gap-3 text-neutral-500">
              <FolderKanban className="h-12 w-12 text-neutral-700" />
              <p className="text-sm">{t("project.noProjects")}</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {projects.map((project) => (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="group rounded-xl border border-neutral-800 bg-neutral-900/50 p-5 transition-all hover:border-neutral-700 hover:bg-neutral-900"
              >
                <div className="flex items-start justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-950/50 ring-1 ring-indigo-800/30">
                    <Sparkles className="h-5 w-5 text-indigo-400" />
                  </div>
                </div>
                <h3 className="mt-4 font-semibold text-neutral-100 transition-colors group-hover:text-indigo-300">
                  {project.name}
                </h3>
                {project.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-neutral-500">
                    {project.description}
                  </p>
                )}
                <p className="mt-3 text-xs text-neutral-600">
                  {formatDate(project.createdAt)}
                </p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
