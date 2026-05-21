"use client";

import { useEffect, useState } from "react";

interface Props {
  scope: "movies" | "series";
}

export default function PersonalityCard({ scope }: Props) {
  const [statement, setStatement] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchStatement(refresh = false) {
    try {
      const res = await fetch("/api/profile/personality", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, refresh }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as Record<string, unknown>;
        setError((data.error as string) ?? "Analiz yüklenemedi.");
        return;
      }
      const data = await res.json() as { statement: string; generatedAt: string; cached: boolean };
      setStatement(data.statement);
      setGeneratedAt(data.generatedAt);
      setError(null);
    } catch {
      setError("Analiz yüklenemedi.");
    }
  }

  useEffect(() => {
    setLoading(true);
    setStatement(null);
    setGeneratedAt(null);
    setError(null);
    fetchStatement(false).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  async function handleRefresh() {
    setRefreshing(true);
    await fetchStatement(true);
    setRefreshing(false);
  }

  return (
    <div
      className="rounded-2xl bg-white border border-[#E5E7EB] p-6"
      style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF]">
          Kişilik Analizi
        </h3>
        {generatedAt && !loading && (
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-1 text-[10px] text-[#6B7280] hover:text-[#111827] transition-colors disabled:opacity-50"
            aria-label="Yenile"
          >
            <span
              className={`material-symbols-outlined text-[14px] ${refreshing ? "animate-spin" : ""}`}
            >
              refresh
            </span>
            Yenile
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          <div className="h-3 bg-[#F1F5F9] rounded animate-pulse" />
          <div className="h-3 bg-[#F1F5F9] rounded animate-pulse w-5/6" />
          <div className="h-3 bg-[#F1F5F9] rounded animate-pulse w-4/6" />
          <div className="h-3 bg-[#F1F5F9] rounded animate-pulse w-3/4" />
        </div>
      ) : error ? (
        <p className="text-[12px] text-rose-600 leading-relaxed">{error}</p>
      ) : (
        <>
          <p className="font-sans text-[13px] text-[#374151] leading-relaxed">{statement}</p>
          {generatedAt && (
            <p className="font-sans text-[9px] text-[#9CA3AF] mt-3">
              Oluşturuldu: {new Date(generatedAt).toLocaleDateString("tr-TR")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
