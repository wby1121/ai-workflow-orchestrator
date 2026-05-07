"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import apiClient from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Plus, Workflow, ArrowLeft, Loader2, Trash2 } from "lucide-react";
import Topbar from "@/components/layout/topbar";

interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

interface WorkflowItem {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
  createdAt: string;
}

export default function ProjectDetailPage() {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const router = useRouter();
  const projectId = params.projectId as string;

  const [project, setProject] = useState<Project | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projectRes, workflowsRes] = await Promise.all([
        apiClient.get(`/projects/${projectId}`) as Promise<{ success: boolean; data: Project }>,
        apiClient.get(`/projects/${projectId}/workflows`) as Promise<{ success: boolean; data: WorkflowItem[] }>,
      ]);
      setProject(projectRes.data);
      setWorkflows(workflowsRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("project.failedToLoad"));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleDelete = async (e: React.MouseEvent, workflowId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(t("workflow.confirmDelete"))) return;
    try {
      await apiClient.delete(`/workflows/${workflowId}`);
      setWorkflows((prev) => prev.filter((w) => w.id !== workflowId));
    } catch (err) {
      alert(err instanceof Error ? err.message : t("workflow.failedToSave"));
    }
  };

  const handleCreateWorkflow = async () => {
    try {
      const workflowRes = (await apiClient.post(`/projects/${projectId}/workflows`, {
        name: "New Workflow",
      })) as { success: boolean; data: WorkflowItem };
      const workflow = workflowRes.data;
      setWorkflows((prev) => [workflow, ...prev]);
      router.push(`/projects/${projectId}/workflows/${workflow.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("project.failedToCreate"),
      );
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      return new Date(dateStr).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return dateStr;
    }
  };

  if (loading) {
    return (
      <div className="flex h-full flex-col">
        <Topbar />
        <div className="flex flex-1 items-center justify-center text-neutral-500">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
            <span className="text-sm">{t("project.loading")}</span>
          </div>
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex h-full flex-col">
        <Topbar />
        <div className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-4 text-neutral-500">
            <p className="text-sm text-red-400">{error || t("project.notFound")}</p>
            <button
              type="button"
              onClick={fetchData}
              className="rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-300 transition-colors hover:bg-neutral-800"
            >
              {t("common.retry")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <Topbar>
        <button
          type="button"
          onClick={handleCreateWorkflow}
          className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          {t("workflow.newWorkflow")}
        </button>
      </Topbar>

      <div className="flex-1 overflow-y-auto">
        {/* Project header */}
        <div className="border-b border-neutral-800 px-6 py-6">
          <div className="flex items-center gap-2 text-sm text-neutral-500">
            <Link
              href="/projects"
              className="transition-colors hover:text-neutral-300"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <span className="sr-only">{t("common.back")}</span>
          </div>
          <h1 className="mt-3 text-2xl font-bold text-neutral-100">
            {project.name}
          </h1>
          {project.description && (
            <p className="mt-1 text-sm text-neutral-500">
              {project.description}
            </p>
          )}
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-6 mt-4 rounded-lg border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {/* Workflows section */}
        <div className="px-6 py-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-neutral-400">
            {t("workflow.title")}
          </h2>

          {workflows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-800 py-16 text-neutral-500">
              <Workflow className="h-10 w-10 text-neutral-700" />
              <p className="text-sm">{t("workflow.noWorkflows")}</p>
              <button
                type="button"
                onClick={handleCreateWorkflow}
                className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                {t("workflow.createFirst")}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {workflows.map((wf) => (
                <Link
                  key={wf.id}
                  href={`/projects/${projectId}/workflows/${wf.id}`}
                  className="group rounded-xl border border-neutral-800 bg-neutral-900/50 p-5 transition-all hover:border-neutral-700 hover:bg-neutral-900"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-950/50 ring-1 ring-indigo-800/30">
                      <Workflow className="h-5 w-5 text-indigo-400" />
                    </div>
                    <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs font-medium text-neutral-400">
                      {t("workflow.version")}{wf.version}
                    </span>
                  </div>
                  <h3 className="mt-4 font-semibold text-neutral-100 transition-colors group-hover:text-indigo-300">
                    {wf.name}
                  </h3>
                  <div className="mt-3 flex items-center justify-between">
                    <p className="text-xs text-neutral-600">
                      {formatDate(wf.updatedAt)}
                    </p>
                    <button
                      onClick={(e) => handleDelete(e, wf.id)}
                      className="rounded p-1 text-neutral-600 opacity-0 transition-all hover:bg-red-900/30 hover:text-red-400 group-hover:opacity-100"
                      title={t("workflow.delete")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
