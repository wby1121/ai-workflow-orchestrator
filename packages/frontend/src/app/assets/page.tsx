"use client";

import { useCallback, useEffect, useState } from "react";
import apiClient from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Image, Film, FileAudio, FileText, AlertCircle } from "lucide-react";
import Topbar from "@/components/layout/topbar";

type AssetType = "image" | "video" | "audio" | "document" | string;

interface Asset {
  id: string;
  name: string;
  assetType: AssetType;
  thumbnailUrl?: string;
  overallScore?: number;
  createdAt: string;
  fileSizeKb?: number;
}

const typeConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  image: { label: "Image", color: "bg-blue-950/50 text-blue-400 ring-blue-800/30", icon: Image },
  video: { label: "Video", color: "bg-purple-950/50 text-purple-400 ring-purple-800/30", icon: Film },
  audio: { label: "Audio", color: "bg-amber-950/50 text-amber-400 ring-amber-800/30", icon: FileAudio },
  document: { label: "Document", color: "bg-emerald-950/50 text-emerald-400 ring-emerald-800/30", icon: FileText },
};

function getTypeConfig(type: AssetType) {
  return typeConfig[type] ?? {
    label: type.charAt(0).toUpperCase() + type.slice(1),
    color: "bg-neutral-800 text-neutral-400 ring-neutral-700",
    icon: AlertCircle,
  };
}

export default function AssetsPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await apiClient.get("/assets")) as { success: boolean; data: Asset[] };
      setAssets(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load assets");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAssets();
  }, [fetchAssets]);

  return (
    <div className="flex h-full flex-col">
      <Topbar>
        <div className="text-sm text-neutral-400">
          {!loading && `${assets.length} asset${assets.length !== 1 ? "s" : ""}`}
        </div>
      </Topbar>

      {/* Error banner */}
      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-400">
          {error}
          <button
            type="button"
            onClick={fetchAssets}
            className="ml-2 underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-6 py-6">
        {loading ? (
          <div className="flex h-full items-center justify-center text-neutral-500">
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-600 border-t-indigo-400" />
              <span className="text-sm">Loading assets...</span>
            </div>
          </div>
        ) : assets.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="flex flex-col items-center gap-3 text-neutral-500">
              <Image className="h-12 w-12 text-neutral-700" />
              <p className="text-sm">No assets yet. Assets will appear here once uploaded.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {assets.map((asset) => {
              const cfg = getTypeConfig(asset.assetType);
              const Icon = cfg.icon;
              return (
                <div
                  key={asset.id}
                  className="group relative overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/50 transition-all hover:border-neutral-700"
                >
                  {/* Thumbnail or fallback */}
                  <div className="aspect-video w-full overflow-hidden bg-neutral-900">
                    {asset.thumbnailUrl ? (
                      <img
                        src={asset.thumbnailUrl}
                        alt={asset.name}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Icon className="h-10 w-10 text-neutral-700" />
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-1 text-sm font-medium text-neutral-200">
                        {asset.name}
                      </p>
                      {asset.overallScore != null && (
                        <span
                          className={cn(
                            "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                            asset.overallScore >= 0.8
                              ? "bg-green-950/50 text-green-400"
                              : asset.overallScore >= 0.5
                                ? "bg-amber-950/50 text-amber-400"
                                : "bg-red-950/50 text-red-400",
                          )}
                        >
                          {(asset.overallScore * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ${cfg.color}`}
                      >
                        <Icon className="h-3 w-3" />
                        {cfg.label}
                      </span>
                      {asset.fileSizeKb != null && (
                        <span className="text-[10px] text-neutral-600">
                          {asset.fileSizeKb < 1024
                            ? `${asset.fileSizeKb.toFixed(0)} KB`
                            : `${(asset.fileSizeKb / 1024).toFixed(1)} MB`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

