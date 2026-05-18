"use client";

/**
 * Wave 16 — EnrichmentStatusBanner
 *
 * Polls /api/jobs/active?kind=library-enrichment every 5 seconds.
 * Shows a sticky amber banner while the pipeline is running.
 * Disappears when no active jobs remain.
 *
 * TR locale.
 */

import { useEffect, useState, useCallback } from "react";
import { useAuthStore } from "@/store/useAuthStore";

interface ActiveJob {
  id: string;
  kind: string;
  status: "queued" | "running";
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

const POLL_INTERVAL_MS = 5000;

function formatScope(scope: string | undefined): string {
  if (scope === "movies") return "film";
  if (scope === "series") return "dizi";
  if (scope === "music") return "müzik";
  return "öğe";
}

export default function EnrichmentStatusBanner() {
  const user = useAuthStore((s) => s.user);
  const [jobs, setJobs] = useState<ActiveJob[]>([]);
  const [dismissed, setDismissed] = useState(false);

  const fetchJobs = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/jobs/active?kind=library-enrichment", {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs: ActiveJob[] };
      setJobs(data.jobs ?? []);
    } catch {
      // Poll silently — network errors tolerated
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    setDismissed(false);
    fetchJobs();
    const id = setInterval(fetchJobs, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [user, fetchJobs]);

  if (!user || jobs.length === 0 || dismissed) return null;

  const job = jobs[0];
  const scope = (job.payload?.scope as string | undefined) ?? undefined;
  const scopeLabel = formatScope(scope);

  // Extract progress from result if partially filled
  const dnaAnalyzed = typeof job.result?.dnaAnalyzed === "number" ? job.result.dnaAnalyzed : null;
  const dnaTotal = dnaAnalyzed !== null ? dnaAnalyzed : null;

  const statusLabel =
    job.status === "queued"
      ? "Kuyrukta bekliyor..."
      : dnaTotal !== null
      ? `${scopeLabel} DNA analizi: ${dnaTotal} tamamlandı`
      : `${scopeLabel.charAt(0).toUpperCase() + scopeLabel.slice(1)} kütüphanesi zenginleştiriliyor...`;

  return (
    <div
      className="sticky top-0 z-40 flex items-center justify-between gap-3 px-4 py-2.5
                 bg-amber-500/10 border-b border-amber-500/30 backdrop-blur-sm"
      role="status"
      aria-live="polite"
    >
      {/* Spinner */}
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className="material-symbols-outlined text-[16px] text-amber-600 shrink-0"
          style={{ animation: "spin 2s linear infinite" }}
        >
          autorenew
        </span>
        <p className="font-sans text-[12px] text-amber-700 leading-snug truncate">
          <strong>Kütüphane zenginleştiriliyor</strong> — {statusLabel} (~30dk)
        </p>
      </div>

      {/* Dismiss */}
      <button
        onClick={() => setDismissed(true)}
        aria-label="Bildirimi kapat"
        className="shrink-0 p-1 rounded-lg hover:bg-amber-500/20 transition-colors"
      >
        <span className="material-symbols-outlined text-[14px] text-amber-600">close</span>
      </button>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
