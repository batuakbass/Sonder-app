"use client";

import { useEffect, useState, useCallback } from "react";

interface Props {
  scope: "movies" | "series";
}

interface PersonalityState {
  statement: string;
  generatedAt: string;
}

// 7 gün → bu sürede aynı kullanıcı/scope için AI'ya gidilmez.
const LOCAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function localKey(scope: "movies" | "series"): string {
  return `kozmos:personality:${scope}`;
}

function readLocal(scope: "movies" | "series"): PersonalityState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(localKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersonalityState & { savedAt?: number };
    if (!parsed.statement) return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > LOCAL_TTL_MS) return null;
    return { statement: parsed.statement, generatedAt: parsed.generatedAt };
  } catch {
    return null;
  }
}

function writeLocal(scope: "movies" | "series", state: PersonalityState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      localKey(scope),
      JSON.stringify({ ...state, savedAt: Date.now() }),
    );
  } catch {
    // quota / private mode — sessizce devam
  }
}

function clearLocal(scope: "movies" | "series"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(localKey(scope));
  } catch {
    // ignore
  }
}

export default function PersonalityCard({ scope }: Props) {
  const [statement, setStatement] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStatement = useCallback(
    async (refresh: boolean): Promise<boolean> => {
      try {
        const res = await fetch("/api/profile/personality", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope, refresh }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          setError((data.error as string) ?? "Analiz yüklenemedi.");
          return false;
        }
        const data = (await res.json()) as {
          statement: string;
          generatedAt: string;
          cached: boolean;
        };
        setStatement(data.statement);
        setGeneratedAt(data.generatedAt);
        setError(null);
        writeLocal(scope, { statement: data.statement, generatedAt: data.generatedAt });
        return true;
      } catch {
        setError("Analiz yüklenemedi.");
        return false;
      }
    },
    [scope],
  );

  // Mount / scope change: önce localStorage'a bak, varsa onu göster, AI'ya GİTME.
  useEffect(() => {
    setLoading(true);
    setError(null);
    const local = readLocal(scope);
    if (local) {
      setStatement(local.statement);
      setGeneratedAt(local.generatedAt);
      setLoading(false);
      return;
    }
    // İlk kez → sunucudan (sunucu da Supabase cache'e bakar; cache miss → AI çağrısı)
    setStatement(null);
    setGeneratedAt(null);
    fetchStatement(false).finally(() => setLoading(false));
  }, [scope, fetchStatement]);

  async function handleRefresh() {
    setRefreshing(true);
    clearLocal(scope);
    setStatement(null);
    setGeneratedAt(null);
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
            title="AI'dan yeniden istemek için tıkla"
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
          <p className="font-sans text-[13px] text-[#374151] leading-relaxed whitespace-pre-line">
            {statement}
          </p>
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
