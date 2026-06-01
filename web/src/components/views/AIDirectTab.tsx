"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { m } from "framer-motion";
import { useDiscoverCacheStore, type AIResultItem } from "@/store/useDiscoverCacheStore";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";
import CardActionSheet from "@/components/CardActionSheet";
import { compatibilityColor } from "@/lib/recommender/compatibility";

// ── Types ─────────────────────────────────────────────────────────────────────

// Type alias kept for backwards compat — actual type lives in useDiscoverCacheStore
type ResultItem = AIResultItem;

interface ProfileSummary {
  totalRated: number;
  topThemes: string[];
  topPersons: string[];
}

// ── ResultCard (smaller poster, CardActionSheet on click) ────────────────────

function ResultCard({
  item,
  scope,
}: {
  item: ResultItem;
  scope: "movies" | "series";
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { addMovie } = useMovieStore();
  const { addSeries } = useSeriesStore();

  const goToDetail = () => {
    router.push(`/${scope}/${item.tmdbId}`);
    setOpen(false);
  };

  const addToLibrary = async () => {
    const yearStr = item.year ? String(item.year) : "";
    if (scope === "movies") {
      await addMovie({
        tmdbId: item.tmdbId,
        title: item.title,
        posterUrl: item.posterUrl ?? "",
        year: yearStr,
        overview: "",
        status: "backlog",
      });
    } else {
      await addSeries({
        tmdbId: item.tmdbId,
        title: item.title,
        posterUrl: item.posterUrl ?? "",
        year: yearStr,
        overview: "",
        status: "backlog",
      });
    }
    setOpen(false);
  };

  return (
    <>
      <div
        className="relative h-full w-full rounded-xl overflow-hidden cursor-pointer group border border-white/20 bg-surface-raised"
        style={{ boxShadow: "0 4px 14px -4px rgba(0,0,0,0.10)" }}
        onClick={() => setOpen(true)}
      >
        <div className="absolute inset-0">
          {item.posterUrl ? (
            <img
              src={item.posterUrl}
              alt={item.title}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary font-sans text-[10px]">
              {item.title}
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent opacity-80" />
        </div>

        {/* Faz 2: uygunluk rozeti — poster sol üstü (DNA varsa) */}
        {typeof item.compatibility === "number" && (
          <div className="absolute top-1.5 left-1.5 z-10 rounded-md px-1.5 py-0.5 bg-black/60 backdrop-blur-sm">
            <span className="text-[10px] font-bold tabular-nums" style={{ color: compatibilityColor(item.compatibility) }}>
              %{item.compatibility}
            </span>
          </div>
        )}

        <div className="absolute bottom-0 left-0 w-full p-2 flex flex-col justify-end">
          <h3 className="font-sans text-[10px] font-semibold text-white leading-tight line-clamp-2 drop-shadow">
            {item.title}
          </h3>
          <p className="text-[9px] text-white/65 font-medium mt-0.5">{item.year}</p>
        </div>
      </div>

      <CardActionSheet
        open={open}
        onClose={() => setOpen(false)}
        title={item.title}
        subtitle={item.year ? String(item.year) : undefined}
        posterUrl={item.posterUrl ?? undefined}
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[14px] text-yellow-400">star</span>
            <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              TMDB · {item.vote_average?.toFixed(1) ?? "—"}
            </span>
          </div>

          <div className="rounded-xl px-4 py-3" style={{ background: "var(--surface-raised)" }}>
            <p
              className="text-[9px] tracking-[0.15em] uppercase mb-1.5"
              style={{ color: "var(--text-tertiary)" }}
            >
              AI Analizi
            </p>
            <p
              className="text-[12px] leading-relaxed"
              style={{ color: "var(--text-primary)" }}
            >
              {item.reason}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <button
              onClick={goToDetail}
              className="w-full py-2.5 rounded-xl text-[11px] uppercase tracking-wider font-semibold flex items-center justify-center gap-2 transition-colors"
              style={{
                background: "var(--text-primary)",
                color: "var(--bg)",
              }}
            >
              <span className="material-symbols-outlined text-[15px]">open_in_new</span>
              Detay Sayfası
            </button>
            <button
              onClick={addToLibrary}
              className="w-full py-2.5 border rounded-xl text-[11px] uppercase tracking-wider font-medium flex items-center justify-center gap-2 transition-colors"
              style={{
                borderColor: "var(--border)",
                color: "var(--text-primary)",
                background: "transparent",
              }}
            >
              <span className="material-symbols-outlined text-[15px]">add</span>
              Listeme Ekle
            </button>
          </div>

          <p
            className="text-[10px] text-center leading-relaxed"
            style={{ color: "var(--text-tertiary)" }}
          >
            DNA analizi listeye ekledikten sonra kartın detay panelinden çıkarılır.
          </p>
        </div>
      </CardActionSheet>
    </>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface Props {
  scope: "movies" | "series";
  /** Legacy — kart artık CardActionSheet ile router'a kendi push ediyor. Parent
   *  hâlâ MovieItem/SeriesItem'a özel handleOpenDetail geçirebilsin diye gevşek tip. */
  onDetail?: (item: never) => void;
}

export default function AIDirectTab({ scope, onDetail: _onDetail }: Props) {
  void _onDetail;
  // Tab dışı persist — prompt, results, deepMode kaybolmasın
  const cached = useDiscoverCacheStore((s) => s.ai[scope]);
  const setAICache = useDiscoverCacheStore((s) => s.setAI);

  const prompt = cached.prompt;
  const defaultPrompt = cached.defaultPrompt;
  const deepMode = cached.deepMode;
  const results = cached.results;
  const error = cached.error;
  const promptDirty = cached.promptDirty;

  const setPrompt = (p: string) => setAICache(scope, { prompt: p });
  const setDefaultPrompt = (p: string) => setAICache(scope, { defaultPrompt: p });
  const setDeepMode = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(cached.deepMode) : next;
    setAICache(scope, { deepMode: value });
  };
  const setResults = (items: ResultItem[]) => setAICache(scope, { results: items });
  const setError = (e: string | null) => setAICache(scope, { error: e });
  const setPromptDirty = (d: boolean) => setAICache(scope, { promptDirty: d });

  // UI-only state (component lifecycle ile ölçeklenir)
  const [loading, setLoading] = useState(false);
  const [profileSummary, setProfileSummary] = useState<ProfileSummary | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  // Profil prompt'unu mount/scope değişiminde yükle — ama kullanıcının düzenlediği
  // (promptDirty) ya da daha önce yüklenmiş prompt'u EZME
  useEffect(() => {
    let cancelled = false;
    setProfileLoading(true);
    setProfileSummary(null);

    fetch(`/api/ai-direct/profile-prompt?scope=${scope}`)
      .then((r) => r.json())
      .then((data: { prompt?: string; profileSummary?: ProfileSummary }) => {
        if (cancelled) return;
        const p = data.prompt ?? "";
        // defaultPrompt her zaman güncellensin (Varsayılana dön butonu için)
        setDefaultPrompt(p);
        // Kullanıcı dokunmadıysa VE cache'te prompt yoksa default'u koy
        if (!cached.promptDirty && !cached.prompt) {
          setPrompt(p);
        }
        if (data.profileSummary) setProfileSummary(data.profileSummary);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Profil yüklenemedi."
        );
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  // Send to AI
  async function handleSend() {
    if (prompt.length < 50) return;
    setLoading(true);
    setError(null);
    setResults([]);

    try {
      const res = await fetch("/api/ai-direct/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, prompt, deepMode }),
      });
      const data = await res.json() as { items?: ResultItem[]; error?: string };
      if (!res.ok) {
        setError(data.error ?? "AI yanıt vermiyor.");
        return;
      }
      const items = data.items ?? [];
      setResults(items);
      if (items.length === 0) {
        setError("AI önerileri TMDB'de bulunamadı. Farklı bir prompt deneyin.");
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Bilinmeyen hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="text-center">
        <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
          AI Önerisi — Son Kapı
        </p>
        <p className="text-[11px] text-text-secondary max-w-[280px] mx-auto mt-1 leading-relaxed">
          Profilin AI&apos;ya direkt yollanır. Filtre yok, gate yok — sadece derin analiz.
        </p>
      </div>

      {/* Profile summary chips */}
      {profileSummary && (
        <div
          className="border border-border rounded-2xl bg-white p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <p className="font-sans text-[9px] tracking-widest uppercase text-text-tertiary mb-2">
            Profilinden Derlenenler
          </p>
          <p className="font-sans text-[11px] text-text-primary">
            {profileSummary.totalRated} puanlı içerik
            {profileSummary.topThemes.length > 0
              ? ` · ${profileSummary.topThemes.length} tema`
              : ""}
            {profileSummary.topPersons.length > 0
              ? ` · ${profileSummary.topPersons.length} kişi`
              : ""}
          </p>
          {profileSummary.topThemes.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {profileSummary.topThemes.slice(0, 5).map((theme) => (
                <span
                  key={theme}
                  className="px-2 py-0.5 bg-surface-raised rounded-full text-[9px] text-text-secondary font-sans"
                >
                  {theme}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prompt textarea */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-sans text-[10px] tracking-widest uppercase text-text-tertiary">
            Prompt
          </span>
          {promptDirty && (
            <button
              onClick={() => {
                setPrompt(defaultPrompt);
                setPromptDirty(false);
              }}
              className="text-[10px] text-[#D4B886] hover:underline"
            >
              Varsayılana dön
            </button>
          )}
        </div>
        <textarea
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            setPromptDirty(true);
          }}
          rows={12}
          disabled={profileLoading}
          className="w-full border border-border rounded-2xl px-3.5 py-3 text-[12px] font-sans text-text-primary bg-white leading-relaxed focus:outline-none focus:border-[#6B7280] [&::-webkit-scrollbar]:hidden disabled:opacity-60 resize-none"
          placeholder={profileLoading ? "Profil yükleniyor..." : "Prompt yüklenemedi."}
        />
        <p className="text-[9px] text-text-tertiary mt-1">{prompt.length} karakter</p>
      </div>

      {/* Deep mode toggle */}
      <div className="flex items-center justify-between border border-border rounded-2xl px-4 py-3 bg-white">
        <div className="flex flex-col">
          <span className="font-sans text-[12px] font-medium text-text-primary">
            Derin Mod
          </span>
          <span className="font-sans text-[10px] text-text-secondary">
            {deepMode
              ? "Gemini 2.5 Pro (5 unit · derin analiz)"
              : "Gemini 2.5 Flash (1 unit · hızlı)"}
          </span>
        </div>
        <button
          onClick={() => setDeepMode((v) => !v)}
          className={`relative w-11 h-6 rounded-full transition-colors ${
            deepMode ? "bg-[#D4B886]" : "bg-border"
          }`}
          aria-pressed={deepMode}
          aria-label="Derin mod"
        >
          <m.div
            className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-sm"
            animate={{ left: deepMode ? 22 : 2 }}
            transition={{ type: "spring", stiffness: 500, damping: 32 }}
          />
        </button>
      </div>

      {/* Send button */}
      <m.button
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.97 }}
        onClick={handleSend}
        disabled={loading || prompt.length < 50 || profileLoading}
        className="w-full py-3 rounded-2xl bg-text-primary text-white font-sans text-[13px] font-medium disabled:opacity-50 transition-opacity flex items-center justify-center gap-2"
      >
        {loading ? (
          <>
            <span className="material-symbols-outlined text-[16px] animate-spin">
              progress_activity
            </span>
            {deepMode ? "Derin analiz yapılıyor..." : "Düşünüyor..."}
          </>
        ) : (
          <>
            <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
            AI&apos;ya Gönder
          </>
        )}
      </m.button>

      {/* Error */}
      {error && (
        <div className="border border-rose-200 bg-rose-50 rounded-2xl px-4 py-3">
          <p className="text-[11px] text-rose-600 font-sans">{error}</p>
        </div>
      )}

      {/* Results */}
      {results.length > 0 && (
        <div>
          <p className="font-sans text-[10px] tracking-widest uppercase text-text-tertiary mb-3">
            {results.length} öneri
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2 sm:gap-3">
            {results.map((item) => (
              <div key={item.tmdbId} className="aspect-[2/3]">
                <ResultCard item={item} scope={scope} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
