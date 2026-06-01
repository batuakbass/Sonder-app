"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { m, AnimatePresence, useMotionValue, useTransform, PanInfo } from "framer-motion";
import { useMovieStore, MovieItem, DiscoverMovieItem } from "@/store/useMovieStore";
import MovieDnaRadarChart from "@/components/MovieDnaRadarChart";
import DnaInsightCard from "@/components/DnaInsightCard";
import { fetchFavCentroid, type FavCentroid } from "@/lib/profile/favCentroidClient";
import { compatibilityColor } from "@/lib/recommender/compatibility";
import CardActionSheet from "@/components/CardActionSheet";
import DiscoverDnaSection from "@/components/DiscoverDnaSection";
import SortableLibraryGrid from "@/components/SortableLibraryGrid";
import { type ItemCompat } from "@/lib/profile/tasteRefsClient";
import MasonryGallery from "@/components/MasonryGallery";
import LetterboxdImportModal from "@/components/LetterboxdImportModal";
import RecommendationReasonModal, { ReasonModalItem } from "@/components/RecommendationReasonModal";
import KeywordsTab from "./KeywordsTab";
import AIDirectTab from "./AIDirectTab";
import CuratedListsView from "./CuratedListsView";
import { useRouter } from "next/navigation";

const TMDB_KEY = process.env.NEXT_PUBLIC_TMDB_API_KEY || "";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

// Wave 17: Telemetry fire-and-forget helper
function sendTelemetry(
  action: "clicked" | "dismissed" | "rated",
  item: { tmdbId: number; source?: string },
  rating?: number,
) {
  fetch("/api/telemetry/recommendation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action,
      scope: "movies",
      extId: String(item.tmdbId),
      source: item.source ?? "external",
      ...(rating !== undefined ? { rating } : {}),
    }),
  }).catch(() => {});
}

// ─── Arama arayüzü ────────────────────────────────────────────────────────────
function SearchPanel({ onClose }: { onClose: () => void }) {
  const { addMovie } = useMovieStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      setLoading(true);
      try {
        const res = await fetch(
          `https://api.themoviedb.org/3/search/movie?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}&language=tr-TR`
        );
        const data = await res.json();
        const sorted = (data.results || []).sort((a: any, b: any) => (b.vote_count || 0) - (a.vote_count || 0));
        setResults(sorted);
      } catch {
        // sessiz hata
      } finally {
        setLoading(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
  };

  const handleAdd = (movie: any) => {
    addMovie({
      tmdbId: movie.id,
      title: movie.title || movie.original_title || "",
      posterUrl: movie.poster_path ? `${TMDB_IMG}${movie.poster_path}` : "",
      year: movie.release_date?.split("-")[0] || "",
      overview: movie.overview || "",
      status: "backlog",
    });
    setQuery("");
    setResults([]);
    onClose();
  };

  return (
    <m.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className="flex flex-col gap-3 bg-white border border-border rounded-2xl p-4 shadow-float"
      style={{ boxShadow: "var(--shadow-float)" }}
    >
      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Film adı yazın (İngilizce daha iyi sonuç verir)"
          autoFocus
          className="flex-1 bg-bg border border-border rounded-xl px-3 py-2.5 text-[13px] font-sans text-text-primary focus:outline-none placeholder:text-text-tertiary"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="bg-text-primary text-white px-4 rounded-xl text-[20px] disabled:opacity-40 flex items-center justify-center"
        >
          <span className="material-symbols-outlined">search</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-text-secondary p-2"
        >
          <span className="material-symbols-outlined text-[20px]">close</span>
        </button>
      </form>

      <div className="max-h-64 overflow-y-auto flex flex-col gap-2 mt-1">
        {loading && (
          <div className="text-text-secondary text-center text-xs py-4">TMDB aranıyor...</div>
        )}
        {!loading &&
          results.map((r: any) => (
            <div
              key={r.id}
              onClick={() => handleAdd(r)}
              className="flex items-center gap-3 p-2 hover:bg-bg rounded-xl cursor-pointer border border-transparent hover:border-border transition-colors"
            >
              {r.poster_path ? (
                <img
                  src={`https://image.tmdb.org/t/p/w92${r.poster_path}`}
                  alt={r.title}
                  className="w-12 h-16 object-cover rounded-md bg-surface-raised"
                />
              ) : (
                <div className="w-12 h-16 rounded-md bg-surface-raised flex items-center justify-center">
                  <span className="material-symbols-outlined text-[16px] text-text-tertiary">movie</span>
                </div>
              )}
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-sans text-[14px] font-medium text-text-primary line-clamp-1">{r.title}</span>
                <span className="font-sans text-[10px] text-text-secondary">{r.release_date?.split("-")[0]}</span>
              </div>
              <span className="material-symbols-outlined text-text-tertiary text-[18px] shrink-0">add_circle</span>
            </div>
          ))}
        {!loading && results.length === 0 && query && (
          <div className="text-center text-xs text-text-secondary py-2">Sonuç bulunamadı.</div>
        )}
      </div>
    </m.div>
  );
}

// ─── Arşiv: tek film kartı ────────────────────────────────────────────────────
function MovieCard({ item, onDetail, compat }: { item: MovieItem; onDetail?: (item: MovieItem) => void; compat?: ItemCompat }) {
  // Perf (2026-05-31): tüm store yerine tekil action selector'ları — Zustand'da
  // action referansları stabil olduğundan kart, başka bir filmin durumu değişince
  // YENİDEN render olmaz. Yüzlerce kartlı kütüphanede büyük kasma kaynağıydı.
  const updateMovieStatus = useMovieStore((s) => s.updateMovieStatus);
  const rateMovie = useMovieStore((s) => s.rateMovie);
  const removeMovie = useMovieStore((s) => s.removeMovie);
  const analyzeMovieDNA = useMovieStore((s) => s.analyzeMovieDNA);
  const [expanded, setExpanded] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  // Favori centroid — kart açılınca tembel çekilir (cache'li → tek ağ isteği paylaşılır).
  const [favCentroid, setFavCentroid] = useState<FavCentroid>(null);
  useEffect(() => {
    if (expanded) fetchFavCentroid("movies").then(setFavCentroid);
  }, [expanded]);

  const handleAnalyze = async (e: React.MouseEvent, force = false) => {
    e.stopPropagation();
    setAnalyzing(true);
    setAnalyzeError(null);
    const result = await analyzeMovieDNA(item.id, item.tmdbId, item.title, force);
    setAnalyzing(false);
    if (!result.success) setAnalyzeError(result.error || "Hata");
  };

  return (
    <>
    <m.div
      whileHover={{ scale: 1.02, y: -2 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 320, damping: 24 }}
      className="relative h-full w-full rounded-2xl overflow-hidden bg-surface-raised cursor-pointer group border border-white/20"
      style={{ boxShadow: "0 10px 30px -10px rgba(0,0,0,0.1)" }}
      onClick={() => setExpanded((v) => !v)}
    >
      <div className="absolute inset-0">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary font-sans text-xs bg-surface-raised">
            {item.title}
          </div>
        )}
        {/* Persistent bottom gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500" />
      </div>

      {/* Rating badge */}
      {item.status === "completed" && item.rating && (
        <div className="absolute top-2 right-2 bg-black/40 backdrop-blur-md px-2 py-1 rounded-md text-[10px] text-white border border-white/10 font-medium">
          {item.rating}/10
        </div>
      )}

      {/* Uyum rozeti — poster üstünde at-a-glance "bana ne kadar uyuyor". Yoksa DNA etiketi. */}
      {compat?.total != null ? (
        <div
          className="absolute top-2 left-2 bg-black/55 backdrop-blur-md px-2 py-1 rounded-md text-[10px] border border-white/10 font-bold tabular-nums"
          style={{ color: compatibilityColor(compat.total) }}
          title={compat.fav != null ? `Favori uyumu %${compat.fav}` : "DNA uyumu"}
        >
          %{compat.total}
        </div>
      ) : item.dna ? (
        <div className="absolute top-2 left-2 bg-black/40 backdrop-blur-md px-2 py-1 rounded-md text-[9px] text-white/90 border border-white/10 font-medium tracking-widest">
          DNA
        </div>
      ) : null}

      {/* Film Detayı button — daima görünür (mobilde hover yok), rating badge ile çakışmaması için BOTTOM-RIGHT'a alındı */}
      {!expanded && onDetail && (
        <button
          onClick={(e) => { e.stopPropagation(); onDetail(item); }}
          className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center transition-transform z-20 hover:scale-110 active:scale-95"
          aria-label="Film detayı"
          title="Film detayı"
        >
          <span className="material-symbols-outlined text-white" style={{ fontSize: "16px" }}>info</span>
        </button>
      )}

      {/* Default text when not expanded */}
      {!expanded && (
        <div className="absolute bottom-0 left-0 w-full p-4 flex flex-col justify-end">
          <h3 className="font-sans text-[13px] font-bold text-white leading-tight line-clamp-2 shadow-sm">
            {item.title}
          </h3>
          <p className="text-[10px] text-white/70 font-medium mt-0.5">{item.year}</p>
        </div>
      )}

    {/* Action sheet — portal'lı, kart grid'inin dışında full-screen */}
    <CardActionSheet
      open={expanded}
      onClose={() => setExpanded(false)}
      title={item.title}
      subtitle={item.year}
      posterUrl={item.posterUrl}
    >
      <div className="flex flex-col gap-5">
        {/* DNA paneli — tam genişlik, radar 260px */}
        {item.dna && (
          <DnaInsightCard
            dna={item.dna}
            type="movie"
            title="DNA Detay"
            compact={false}
            theme="dark"
            animated={false}
            favoriteComparison={favCentroid}
          />
        )}

        {analyzeError && (
          <span className="text-[11px] text-rose-400">{analyzeError}</span>
        )}

        {/* Aksiyon butonları */}
        <div className="flex flex-col gap-2">
          {!item.dna ? (
            <button
              onClick={(e) => handleAnalyze(e, false)}
              disabled={analyzing}
              className="w-full py-2.5 border border-border hover:bg-surface-raised transition-colors rounded-xl text-[11px] text-text-primary uppercase tracking-wider disabled:opacity-50 font-medium"
            >
              {analyzing ? "Analiz ediliyor..." : "DNA Çıkar"}
            </button>
          ) : (
            <button
              onClick={(e) => handleAnalyze(e, true)}
              disabled={analyzing}
              className="w-full py-2 border border-border hover:bg-surface-raised transition-colors rounded-xl text-[10px] text-text-secondary uppercase tracking-wider disabled:opacity-50 font-medium flex items-center justify-center gap-1.5"
              title="Eski/eksik DNA'yı silip taze AI analizi yapar"
            >
              <span className="material-symbols-outlined text-[13px]">refresh</span>
              {analyzing ? "Yeniden analiz ediliyor..." : "DNA'yı Yeniden Analiz Et"}
            </button>
          )}

          {item.status === "backlog" && (
            <button
              onClick={() => { updateMovieStatus(item.id, "in_progress"); setExpanded(false); }}
              className="w-full py-2.5 bg-surface-raised hover:bg-surface-hover transition-colors rounded-xl text-[11px] text-text-primary uppercase tracking-wider font-medium"
            >
              İzleniyor
            </button>
          )}
          {item.status !== "completed" && (
            <button
              onClick={() => { updateMovieStatus(item.id, "completed"); setExpanded(false); }}
              className="w-full py-2.5 bg-text-primary hover:opacity-90 transition-opacity text-bg rounded-xl text-[11px] uppercase tracking-wider font-bold"
            >
              İzlendi
            </button>
          )}

          {item.status === "completed" && (
            <div className="bg-surface-raised border border-border p-3 rounded-xl">
              <p className="text-[9px] text-text-tertiary text-center mb-2 uppercase tracking-wider">Puan Ver</p>
              <div className="flex justify-between items-center gap-1">
                {[1,2,3,4,5,6,7,8,9,10].map((n) => (
                  <button
                    key={n}
                    onClick={() => { rateMovie(item.id, n); setExpanded(false); }}
                    className={`flex-1 py-1.5 rounded text-[11px] font-medium transition-all ${
                      (item.rating || 0) >= n
                        ? n >= 8 ? "bg-emerald-500 text-white" : n >= 5 ? "bg-amber-400 text-white" : "bg-rose-400 text-white"
                        : "text-text-tertiary hover:text-text-secondary bg-bg"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            onClick={() => { removeMovie(item.id); setExpanded(false); }}
            className="w-full py-2 text-rose-400/80 hover:text-rose-400 text-[11px] uppercase mt-1 transition-colors font-medium"
          >
            Kaldır
          </button>
        </div>
      </div>
    </CardActionSheet>
    </m.div>
    </>
  );
}

// ─── Arşiv sekmesi ───────────────────────────────────────────────────────────
// ─── İzlenenler ve Profil Sekmesi ──────────────────────────────────────────────
function WatchedTab({ onBack, onDetail }: { onBack: () => void; onDetail?: (item: MovieItem) => void }) {
  const { movieLibrary, userMovieDNA } = useMovieStore();
  
  const completed = movieLibrary
    .filter((m) => m.status === "completed")
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));

  return (
    <div className="flex flex-col gap-6">
      <button
        onClick={onBack}
        className="flex items-center gap-1 text-text-secondary hover:text-text-primary transition-colors w-fit"
      >
        <span className="material-symbols-outlined text-[16px]">arrow_back</span>
        <span className="font-sans text-[10px] uppercase tracking-widest">Arşive Dön</span>
      </button>

      {userMovieDNA ? (
        <div className="flex flex-col items-center gap-3 py-6 border border-border rounded-2xl bg-white relative overflow-hidden" style={{ boxShadow: "var(--shadow-card)" }}>
          <span className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
            Kişisel Seyir Profili
          </span>
          <p className="text-[11px] text-text-secondary max-w-[240px] text-center leading-relaxed">
            İzlediğiniz {completed.length} filmin ortalama analizlerinden oluşturulan sinema DNA'nız.
          </p>
          <div className="mt-2">
            <MovieDnaRadarChart dna={userMovieDNA} size={240} />
          </div>
          <div className="flex flex-wrap justify-center gap-1.5 px-4 mt-2">
            {[...(userMovieDNA.atmosphere || []), ...(userMovieDNA.themes || [])].map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full border border-border bg-bg text-text-primary text-[9px] font-sans"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="text-center py-8 border border-border rounded-2xl bg-white" style={{ boxShadow: "var(--shadow-card)" }}>
          <p className="text-text-secondary text-[11px] px-6 leading-relaxed">
            Kişisel seyir profilinizin (DNA) oluşması için en az bir filme 8+ puan vermeli ve o filmi analiz etmelisiniz.
          </p>
        </div>
      )}

      <section>
        <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary border-b border-border pb-2 mb-4">
          İzlenenler ({completed.length})
        </h3>
        {completed.length === 0 ? (
          <div className="text-text-secondary text-xs py-4 px-1">Henüz izlediğiniz bir film yok.</div>
        ) : (
          <SortableLibraryGrid
            scope="movies"
            items={completed}
            defaultSort="rating"
            renderCard={(item, compat) => <MovieCard item={item} onDetail={onDetail} compat={compat} />}
          />
        )}
      </section>
    </div>
  );
}

// ─── Listede (bekleyen + izleniyor) sekmesi ──────────────────────────────────
function ListedTab({ onBack, onDetail }: { onBack: () => void; onDetail?: (item: MovieItem) => void }) {
  const { movieLibrary } = useMovieStore();
  const [chip, setChip] = useState<"all" | "in_progress" | "backlog">("all");

  const inProgress = movieLibrary.filter((m) => m.status === "in_progress");
  const backlog = movieLibrary.filter((m) => m.status === "backlog");
  const all = [...inProgress, ...backlog];

  const visible = chip === "all" ? all : chip === "in_progress" ? inProgress : backlog;

  return (
    <div className="flex flex-col gap-6">
      <button
        onClick={onBack}
        className="flex items-center gap-1 text-text-secondary hover:text-text-primary transition-colors w-fit"
      >
        <span className="material-symbols-outlined text-[16px]">arrow_back</span>
        <span className="font-sans text-[10px] uppercase tracking-widest">Arşive Dön</span>
      </button>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: "all" as const, label: "Tümü", count: all.length },
            { key: "in_progress" as const, label: "İzleniyor", count: inProgress.length },
            { key: "backlog" as const, label: "Bekliyor", count: backlog.length },
          ] as const
        ).map((c) => (
          <button
            key={c.key}
            onClick={() => setChip(c.key)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-sans transition-colors border ${
              chip === c.key
                ? "bg-text-primary text-text-inverse border-text-primary"
                : "bg-surface text-text-secondary border-border hover:text-text-primary"
            }`}
          >
            {c.label} <span className="opacity-60 ml-1">{c.count}</span>
          </button>
        ))}
      </div>

      <section>
        <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary border-b border-border pb-2 mb-4">
          Listede ({visible.length})
        </h3>
        {visible.length === 0 ? (
          <div className="text-text-secondary text-xs py-4 px-1">Listende film yok.</div>
        ) : (
          <SortableLibraryGrid
            scope="movies"
            items={visible}
            defaultSort="dna"
            renderCard={(item, compat) => <MovieCard item={item} onDetail={onDetail} compat={compat} />}
          />
        )}
      </section>
    </div>
  );
}

// ─── Arşiv sekmesi ───────────────────────────────────────────────────────────
function ArchiveTab({ onGoToWatched, onGoToListed, onImport, onDetail }: { onGoToWatched: () => void; onGoToListed: () => void; onImport: () => void; onDetail?: (item: MovieItem) => void }) {
  const { movieLibrary } = useMovieStore();
  const [showSearch, setShowSearch] = useState(false);
  const [filter, setFilter] = useState<"all" | "in_progress" | "backlog">("all");

  const backlog = movieLibrary.filter((m) => m.status === "backlog");
  const inProgress = movieLibrary.filter((m) => m.status === "in_progress");
  const completed = movieLibrary
    .filter((m) => m.status === "completed")
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const dnaCount = movieLibrary.filter((m) => m.dna).length;

  const filteredItems =
    filter === "all" ? [...inProgress, ...backlog] : filter === "in_progress" ? inProgress : backlog;

  const renderGrid = (list: MovieItem[]) => {
    if (list.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 py-10">
          <div className="w-12 h-12 rounded-2xl bg-surface-raised flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px] text-text-tertiary">movie</span>
          </div>
          <p className="text-text-tertiary text-[12px]">Bu bölümde henüz film yok.</p>
        </div>
      );
    }
    return (
      <SortableLibraryGrid
        scope="movies"
        items={list}
        defaultSort="dna"
        renderCard={(item, compat) => <MovieCard item={item} onDetail={onDetail} compat={compat} />}
      />
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Stats strip */}
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={onGoToWatched}
          className="flex flex-col items-center gap-0.5 py-3.5 bg-white rounded-2xl hover:bg-bg transition-colors"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{completed.length}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">İzlendi</span>
        </button>
        <button
          onClick={onGoToListed}
          className="flex flex-col items-center gap-0.5 py-3.5 bg-white rounded-2xl hover:bg-bg transition-colors"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{inProgress.length + backlog.length}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">Listede</span>
        </button>
        <div
          className="flex flex-col items-center gap-0.5 py-3.5 bg-white rounded-2xl"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{dnaCount}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">DNA</span>
        </div>
      </div>

      {/* Son İzlenenler — horizontal scroll */}
      {completed.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">Son İzlenenler</h2>
            <button
              onClick={onGoToWatched}
              className="flex items-center gap-0.5 text-[10px] font-sans text-text-secondary hover:text-text-primary transition-colors"
            >
              Tümü <span className="material-symbols-outlined text-[13px]">arrow_forward_ios</span>
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 -mx-4 px-4 [&::-webkit-scrollbar]:hidden">
            {completed.slice(0, 10).map((item) => (
              <button
                key={item.id}
                onClick={() => onDetail && onDetail(item)}
                className="flex-shrink-0 w-[84px] flex flex-col gap-1 text-left cursor-pointer group"
              >
                <div
                  className="relative w-[84px] h-[124px] rounded-xl overflow-hidden bg-surface-raised transition-transform duration-300 group-hover:scale-[1.03]"
                  style={{ boxShadow: "0 4px 14px -4px oklch(0% 0 0 / 0.15)" }}
                >
                  {item.posterUrl ? (
                    <img src={item.posterUrl} alt={item.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary text-[9px]">
                      {item.title}
                    </div>
                  )}
                  {item.rating && (
                    <div className="absolute bottom-1 right-1 bg-black/55 backdrop-blur-sm px-1.5 py-0.5 rounded-md text-[8px] text-white font-semibold">
                      {item.rating}/10
                    </div>
                  )}
                  {item.dna && (
                    <div className="absolute top-1 left-1 px-1.5 py-0.5 bg-black/40 backdrop-blur-sm rounded-md">
                      <span className="text-[7px] text-white/90 tracking-wider font-medium">DNA</span>
                    </div>
                  )}
                </div>
                <p className="font-sans text-[10px] text-text-primary font-medium line-clamp-1 leading-tight group-hover:text-text-primary transition-colors">{item.title}</p>
                <p className="font-sans text-[9px] text-text-tertiary">{item.year}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Search + Import bar */}
      <div className="relative z-20 flex gap-2">
        <AnimatePresence mode="wait">
          {!showSearch ? (
            <m.button
              key="open"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSearch(true)}
              className="flex-1 py-3 rounded-2xl bg-white flex items-center gap-3 px-4 text-text-tertiary hover:text-text-secondary transition-colors"
              style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.07)" }}
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
              <span className="font-sans text-[13px]">Film ara ve kütüphaneye ekle...</span>
            </m.button>
          ) : (
            <SearchPanel key="panel" onClose={() => setShowSearch(false)} />
          )}
        </AnimatePresence>
        {!showSearch && (
          <m.button
            whileHover={{ scale: 1.05, rotate: 2 }}
            whileTap={{ scale: 0.93 }}
            transition={{ type: "spring", stiffness: 360, damping: 20 }}
            onClick={onImport}
            title="Letterboxd'dan İçe Aktar"
            className="shrink-0 w-12 h-12 rounded-2xl bg-gradient-to-br from-[#00C030] to-[#40BCF4] flex items-center justify-center text-white"
            style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.15)" }}
          >
            <span className="font-bold text-[14px]">L</span>
          </m.button>
        )}
      </div>

      {/* Koleksiyon: filter chips + grid */}
      {movieLibrary.length > 0 ? (
        <section>
          <div className="flex gap-2 mb-4 overflow-x-auto [&::-webkit-scrollbar]:hidden">
            {(
              [
                { key: "all" as const, label: "Tümü", count: inProgress.length + backlog.length },
                { key: "in_progress" as const, label: "İzleniyor", count: inProgress.length },
                { key: "backlog" as const, label: "Bekliyor", count: backlog.length },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                onClick={() => setFilter(chip.key)}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-sans transition-all ${
                  filter === chip.key ? "bg-text-primary text-white" : "bg-white text-text-secondary border border-border"
                }`}
                style={filter !== chip.key ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.05)" } : {}}
              >
                {chip.label}
                <span className={`text-[10px] ${filter === chip.key ? "text-white/50" : "text-text-tertiary"}`}>
                  {chip.count}
                </span>
              </button>
            ))}
          </div>
          {renderGrid(filteredItems)}
        </section>
      ) : (
        !showSearch && (
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <div className="w-16 h-16 rounded-3xl bg-surface-raised flex items-center justify-center">
              <span className="material-symbols-outlined text-[30px] text-text-tertiary">movie</span>
            </div>
            <div>
              <p className="font-sans text-[15px] font-semibold text-text-primary mb-1">Kütüphaneniz boş</p>
              <p className="font-sans text-[12px] text-text-tertiary max-w-[200px] leading-relaxed mx-auto">
                Yukarıdan arama yaparak ekleyin ya da Letterboxd geçmişinizi aktarın.
              </p>
            </div>
            <m.button
              whileHover={{ scale: 1.04, y: -2 }}
              whileTap={{ scale: 0.96 }}
              transition={{ type: "spring", stiffness: 320, damping: 22 }}
              onClick={onImport}
              className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-[#00C030] to-[#40BCF4] text-white text-[12px] font-sans font-semibold shadow-lg"
            >
              <span className="font-bold">L</span>
              Letterboxd'dan İçe Aktar
            </m.button>
          </div>
        )
      )}
    </div>
  );
}

// ─── Keşfet: Grid kart ────────────────────────────────────────────────────────
function DiscoverGridCard({
  item,
  onInfo,
  onDetail,
}: {
  item: DiscoverMovieItem;
  onInfo?: (item: DiscoverMovieItem) => void;
  onDetail?: (item: DiscoverMovieItem) => void;
}) {
  const { addFromDiscover, removeFromDiscoverQueue } = useMovieStore();
  const [open, setOpen] = useState(false);

  return (
    <>
    <div
      className="relative h-full w-full rounded-2xl overflow-hidden bg-surface-raised cursor-pointer group border border-white/20"
      style={{ boxShadow: "0 10px 30px -10px rgba(0,0,0,0.1)" }}
      onClick={() => setOpen(true)}
    >
      <div className="absolute inset-0">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary font-sans text-xs bg-surface-raised">
            {item.title}
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500" />
      </div>

      {/* Faz 2: uygunluk rozeti */}
      {typeof item.compatibility === "number" && (
        <div
          className="absolute top-2 left-2 z-10 rounded-full px-2 py-0.5 bg-black/60"
          style={{ border: `1px solid ${compatibilityColor(item.compatibility)}` }}
        >
          <span className="text-[11px] font-bold tabular-nums" style={{ color: compatibilityColor(item.compatibility) }}>
            %{item.compatibility}
          </span>
        </div>
      )}

      {/* (i) info button — tam skor dökümü modalı */}
      {onInfo && (
        <button
          onClick={(e) => { e.stopPropagation(); onInfo(item); }}
          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center z-10"
          aria-label="Neden bu oneri?"
        >
          <span className="material-symbols-outlined text-base text-white">info</span>
        </button>
      )}

      <div className="absolute bottom-0 left-0 w-full p-4 flex flex-col justify-end">
        <h3 className="font-sans text-[13px] font-bold text-white leading-tight line-clamp-2 shadow-sm">
          {item.title}
        </h3>
        <p className="text-[10px] text-white/70 font-medium mt-0.5">{item.year}</p>
      </div>
    </div>

    {/* Detay paneli — portal'lı, scrollable bottom sheet (arşivle parite; "Geç" daima erişilir) */}
    <CardActionSheet
      open={open}
      onClose={() => setOpen(false)}
      title={item.title}
      subtitle={item.year}
      posterUrl={item.posterUrl}
    >
      <div className="flex flex-col gap-4">
        {typeof item.compatibility === "number" && (
          <div
            className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
            style={{ background: "var(--surface-raised)", border: "1px solid var(--border)" }}
          >
            <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-text-tertiary">Sana Uygunluk</span>
            <span className="font-sans text-2xl font-bold tabular-nums leading-none" style={{ color: compatibilityColor(item.compatibility) }}>
              %{item.compatibility}
            </span>
          </div>
        )}

        {item.reason && (
          <div className="rounded-xl px-4 py-3" style={{ background: "var(--surface-raised)" }}>
            <p className="text-[9px] tracking-[0.15em] uppercase mb-1.5 text-text-tertiary">AI Analizi</p>
            <p className="text-[12px] leading-relaxed text-text-primary">{item.reason}</p>
          </div>
        )}

        {/* DNA — cache'ten ya da on-demand analiz (kütüphaneye eklemeden) */}
        <DiscoverDnaSection scope="movies" tmdbId={item.tmdbId} title={item.title} year={item.year} overview={item.overview} />

        <div className="flex flex-col gap-2">
          {onDetail && (
            <button
              onClick={() => { onDetail(item); setOpen(false); }}
              className="w-full py-2.5 rounded-xl text-[11px] uppercase tracking-wider font-semibold flex items-center justify-center gap-2"
              style={{ background: "var(--text-primary)", color: "var(--bg)" }}
            >
              <span className="material-symbols-outlined text-[15px]">open_in_new</span>
              Detay Sayfası
            </button>
          )}
          <button
            onClick={() => { sendTelemetry("clicked", item); addFromDiscover(item); setOpen(false); }}
            className="w-full py-2.5 border border-border rounded-xl text-[11px] uppercase tracking-wider font-medium text-text-primary hover:bg-surface-raised transition-colors flex items-center justify-center gap-2"
          >
            <span className="material-symbols-outlined text-[15px]">add</span>
            Listeme Ekle
          </button>
          <button
            onClick={() => { sendTelemetry("dismissed", item); removeFromDiscoverQueue(item.tmdbId); setOpen(false); }}
            className="w-full py-2 text-text-tertiary hover:text-text-secondary text-[11px] uppercase tracking-wider transition-colors"
          >
            Geç
          </button>
        </div>
      </div>
    </CardActionSheet>
    </>
  );
}

// ─── Keşfet: Swipe kartı (Tinder modu) ───────────────────────────────────────
function SwipeCard({
  item,
  onAccept,
  onReject,
}: {
  item: DiscoverMovieItem;
  onAccept: () => void;
  onReject: () => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-160, 160], [-20, 20]);
  const acceptOpacity = useTransform(x, [20, 100], [0, 1]);
  const rejectOpacity = useTransform(x, [-100, -20], [1, 0]);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 100) onAccept();
    else if (info.offset.x < -100) onReject();
  };

  return (
    <m.div
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragDirectionLock
      // 2026-05 — Mobil kaydırma fix:
      //  - maxHeight 55vh: kart asla buton'ların önünü kesmesin (önceden aspectRatio 2/3 + max-w-320 ile 480px yüksek olabiliyordu)
      //  - touchAction pan-y: vertikal scroll Framer drag'ı bypass etsin
      //  - dragDirectionLock: drag başlatıldığında sadece tek eksende kilitlenir
      style={{ x, rotate, aspectRatio: "2/3", maxHeight: "58vh", touchAction: "pan-y", boxShadow: "var(--shadow-float)" }}
      onDragEnd={handleDragEnd}
      // 2026-05-31 mobil: kart artık genişlik-güdümlü (telefonda yan boşlukları doldurur);
      // maxHeight 58vh güvenliği butonları örtmesini önler.
      className="relative w-full max-w-[min(92vw,360px)] mx-auto rounded-2xl overflow-hidden border border-border bg-white cursor-grab active:cursor-grabbing select-none"
    >
      {item.posterUrl ? (
        <img
          src={item.posterUrl}
          alt={item.title}
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-text-tertiary font-sans text-lg p-6 text-center bg-surface-raised">
          {item.title}
        </div>
      )}

      {/* Accept indicator */}
      <m.div
        style={{ opacity: acceptOpacity }}
        className="absolute top-6 left-6 border-2 border-emerald-400 rounded-lg px-3 py-1 rotate-[-15deg]"
      >
        <span className="font-sans text-emerald-400 text-lg font-bold">EKLE</span>
      </m.div>

      {/* Reject indicator */}
      <m.div
        style={{ opacity: rejectOpacity }}
        className="absolute top-6 right-6 border-2 border-rose-400 rounded-lg px-3 py-1 rotate-[15deg]"
      >
        <span className="font-sans text-rose-400 text-lg font-bold">GEÇ</span>
      </m.div>

      {/* Faz 2: küçük/sessiz uygunluk rozeti — poster sol üstü */}
      {typeof item.compatibility === "number" && (
        <div className="absolute top-2 left-2 z-10 rounded-md px-1.5 py-0.5 bg-black/55 backdrop-blur-sm">
          <span className="font-sans text-[10px] font-semibold tabular-nums" style={{ color: compatibilityColor(item.compatibility) }}>
            %{item.compatibility}
          </span>
        </div>
      )}

      <div className="absolute bottom-0 left-0 w-full p-5 bg-gradient-to-t from-[#111827]/92 via-[#111827]/60 to-transparent">
        <h3 className="font-sans text-[18px] font-semibold text-white leading-tight">{item.title}</h3>
        <p className="font-sans text-[10px] text-white/60 mt-0.5">{item.year}</p>
        <p className="font-sans text-[11px] text-white/75 mt-2 leading-relaxed line-clamp-3">
          {item.reason}
        </p>
      </div>
    </m.div>
  );
}

// ─── Keşfet sekmesi ───────────────────────────────────────────────────────────
function DiscoverTab({ onDetail }: { onDetail?: (item: { tmdbId: number }) => void }) {
  const { movieLibrary, userMovieDNA, discoverQueue, setDiscoverQueue, addFromDiscover, removeFromDiscoverQueue, rejectedMovies } =
    useMovieStore();
  const [viewMode, setViewMode] = useState<"grid" | "swipe">("grid");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<"ai" | "imdb" | "year-new" | "year-old" | "random">("ai");
  const [reasonModal, setReasonModal] = useState<{ open: boolean; item: ReasonModalItem | null }>({ open: false, item: null });
  const [healthStatus, setHealthStatus] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    fetch("/api/health/external").then(r => r.ok ? r.json() : null).then(d => setHealthStatus(d ?? null)).catch(() => {});
  }, []);

  const excludeIds = [...movieLibrary.map((m) => m.tmdbId), ...(rejectedMovies || [])];

  // W14.1 fix: status === "completed" filtresi çok katıydı — Letterboxd import'larında
  // bazı filmler "backlog" veya "in_progress" olarak gelir ama yüksek rating'e sahip olabilir.
  // Düzeltme: rating >= 8 olan herkesi dahil et (status'tan bağımsız), completed olanları öncelikle al.
  const favoriteHighRated = movieLibrary
    .filter((m) => (m.rating || 0) >= 8)
    .sort((a, b) => {
      // completed önce, sonra rating desc
      const aCompleted = a.status === "completed" ? 1 : 0;
      const bCompleted = b.status === "completed" ? 1 : 0;
      if (bCompleted !== aCompleted) return bCompleted - aCompleted;
      return (b.rating || 0) - (a.rating || 0);
    })
    .slice(0, 20); // top 20 favori — discover seed için random 5 seç

  // Discover seed: 20 içinden rastgele 5 (çeşitlilik için)
  const favoriteShuffled = [...favoriteHighRated].sort(() => 0.5 - Math.random()).slice(0, 5);

  const favoriteMovies = favoriteShuffled.slice(0, 3).map((m) => m.title);
  const favoriteTmdbIds = favoriteShuffled
    .map((m) => m.tmdbId)
    .filter((id): id is number => typeof id === "number");

  const handleDiscover = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/movies/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userDNA: userMovieDNA,
          favoriteMovies,
          favoriteTmdbIds, // FAZ 1.6: TMDB recs/similar seed
          excludeTmdbIds: excludeIds,
          filters: {
            genres: selectedGenres.length ? selectedGenres : undefined,
            sort: sortMode,
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || "Keşif başarısız oldu.");
        return;
      }
      const data = await res.json();
      setDiscoverQueue(data.recommendations || []);
    } catch {
      setError("Bağlantı hatası. İnternet bağlantınızı kontrol edin.");
    } finally {
      setLoading(false);
    }
  };

  const currentSwipeItem = discoverQueue[0];

  return (
    <div className="flex flex-col gap-5">
      {/* Filter bar — genre chips + sort + pulse */}
      <div className="space-y-3">
        {/* Genre chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-2 [&::-webkit-scrollbar]:hidden">
          {["Drama","Thriller","Sci-Fi","Comedy","Action","Romance","Horror","Documentary"].map(g => (
            <button
              key={g}
              onClick={() => setSelectedGenres(prev => prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g])}
              className={`px-3 py-1 rounded-full text-xs whitespace-nowrap transition ${
                selectedGenres.includes(g) ? "bg-text-primary text-white" : "bg-surface-raised text-text-secondary hover:bg-border"
              }`}
              aria-pressed={selectedGenres.includes(g)}
            >
              {g}
            </button>
          ))}
        </div>
        {/* Sort + Pulse */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as typeof sortMode)}
            className="bg-white border border-border text-text-primary text-xs rounded-lg px-3 py-1.5"
            aria-label="Siralama"
          >
            <option value="ai">AI Puani</option>
            <option value="imdb">IMDb Puani</option>
            <option value="year-new">Yeniden Eskiye</option>
            <option value="year-old">Eskiden Yeniye</option>
            <option value="random">Rastgele</option>
          </select>
          {/* Algoritma Pulse */}
          {healthStatus && (
            <div className="flex items-center gap-1.5 text-xs text-text-tertiary" title="Veri kaynaklari durumu">
              {Object.entries(healthStatus).slice(0, 7).map(([src, state]) => (
                <span
                  key={src}
                  title={`${src}: ${state}`}
                  className={`w-2 h-2 rounded-full ${
                    state === "closed" || state === "ok" ? "bg-emerald-400" :
                    state === "half-open" ? "bg-amber-400" :
                    "bg-neutral-400"
                  }`}
                />
              ))}
              <span className="ml-1">Algoritma</span>
            </div>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between">
        <button
          onClick={handleDiscover}
          disabled={loading}
          className="flex items-center gap-2 py-2.5 px-4 bg-white border border-border rounded-xl text-[11px] font-sans text-text-primary uppercase tracking-wider disabled:opacity-50 hover:border-[#9CA3AF]/40 transition-colors"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          {loading ? (
            <>
              <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
              Keşfediliyor...
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
              {discoverQueue.length > 0 ? "Yenile" : "Keşfet"}
            </>
          )}
        </button>

        {discoverQueue.length > 0 && (
          <div className="flex items-center gap-1 p-1 bg-surface-raised rounded-xl">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "grid" ? "bg-white text-text-primary" : "text-text-tertiary"}`}
              style={viewMode === "grid" ? { boxShadow: "0 1px 3px oklch(0% 0 0 / 0.06)" } : {}}
            >
              <span className="material-symbols-outlined text-[18px]">grid_view</span>
            </button>
            <button
              onClick={() => setViewMode("swipe")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "swipe" ? "bg-white text-text-primary" : "text-text-tertiary"}`}
              style={viewMode === "swipe" ? { boxShadow: "0 1px 3px oklch(0% 0 0 / 0.06)" } : {}}
            >
              <span className="material-symbols-outlined text-[18px]">swipe</span>
            </button>
          </div>
        )}
      </div>

      {/* Loading Animasyonu */}
      <AnimatePresence>
        {loading && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-5"
          >
            <div className="bg-surface-raised border border-[#111827]/15 rounded-2xl px-5 py-6 flex flex-col items-center gap-4">
              <m.div
                className="w-14 h-14 rounded-full bg-text-primary/10 border border-[#111827]/20 flex items-center justify-center"
                animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
                transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
              >
                <m.span
                  className="material-symbols-outlined text-text-primary text-[24px]"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 3, ease: "linear" }}
                >
                  auto_awesome
                </m.span>
              </m.div>
              <div className="text-center">
                <p className="font-sans text-[16px] text-text-primary mb-1">DNA'nı analiz ediyorum…</p>
                <m.p
                  className="font-sans text-[11px] text-text-secondary leading-relaxed"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                >
                  {userMovieDNA ? "Film zevkine göre kişisel öneriler seçiliyor" : "Popüler filmler arasından seçim yapılıyor"}
                </m.p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <m.div
                  key={i}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.08 }}
                  className="rounded-2xl overflow-hidden bg-surface-raised border border-border"
                >
                  <div className="aspect-[2/3] bg-border animate-pulse" />
                  <div className="p-3 flex flex-col gap-2">
                    <div className="h-3 bg-border rounded animate-pulse w-4/5" />
                    <div className="h-2.5 bg-border rounded animate-pulse w-2/5" />
                  </div>
                </m.div>
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Error */}
      {error && (
        <div className="border border-rose-500/20 bg-rose-500/5 rounded-xl px-4 py-3 text-rose-400 text-[12px] font-sans">
          {error}
        </div>
      )}

      {/* Empty state */}
      {!loading && discoverQueue.length === 0 && !error && (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
          <span className="material-symbols-outlined text-[48px] text-text-tertiary">movie_filter</span>
          <div className="text-center">
            <p className="font-sans text-[16px] font-semibold text-text-primary mb-1">Keşif Motorunu Başlatın</p>
            <p className="font-sans text-[12px] text-text-secondary max-w-[260px] leading-relaxed">
              {userMovieDNA
                ? "Film DNA'nıza göre kişiselleştirilmiş öneriler hazırlanacak."
                : "İzlediklerinizi puanlayarak DNA profilinizi oluşturabilirsiniz."}
            </p>
          </div>
        </div>
      )}

      {/* Grid mode */}
      <AnimatePresence mode="wait">
        {discoverQueue.length > 0 && viewMode === "grid" && (
          <m.div
            key="grid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="w-full"
          >
            <MasonryGallery
              items={discoverQueue.map((item, index) => ({
                id: item.tmdbId.toString(),
                img: item.posterUrl || "",
                height: index % 3 === 0 ? 350 : (index % 2 === 0 ? 400 : 250),
                title: item.title,
                originalItem: item
              }))}
              animateFrom="bottom"
              blurToFocus={true}
              stagger={0.08}
              scaleOnHover={false}
              colorShiftOnHover={false}
              columnsQueries={['(min-width: 1280px)', '(min-width: 900px)', '(min-width: 600px)']}
              columnsValues={[4, 3, 2]}
              columnsDefault={1}
              renderItem={(mItem) => (
                <DiscoverGridCard
                  item={mItem.originalItem as DiscoverMovieItem}
                  onInfo={(it) => setReasonModal({
                    open: true,
                    item: {
                      tmdbId: it.tmdbId,
                      title: it.title,
                      poster: it.posterUrl,
                      year: it.year,
                      reason: it.reason,
                      scoreBreakdown: it.scoreBreakdown,
                      compatibility: it.compatibility,
                    },
                  })}
                  onDetail={onDetail ? (it) => onDetail({ tmdbId: it.tmdbId }) : undefined}
                />
              )}
            />
          </m.div>
        )}

        {/* Swipe mode */}
        {discoverQueue.length > 0 && viewMode === "swipe" && (
          <m.div
            key="swipe"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-6"
          >
            {currentSwipeItem ? (
              <>
                <div className="w-full">
                  <AnimatePresence mode="wait">
                    <m.div
                      key={currentSwipeItem.tmdbId}
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.88, y: -20 }}
                      transition={{ duration: 0.22 }}
                    >
                      <SwipeCard
                        item={currentSwipeItem}
                        onAccept={() => addFromDiscover(currentSwipeItem)}
                        onReject={() => removeFromDiscoverQueue(currentSwipeItem.tmdbId)}
                      />
                    </m.div>
                  </AnimatePresence>
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-6">
                  <button
                    onClick={() => {
                      sendTelemetry("dismissed", currentSwipeItem);
                      removeFromDiscoverQueue(currentSwipeItem.tmdbId);
                    }}
                    className="w-14 h-14 rounded-full border-2 border-rose-500/40 flex items-center justify-center text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[24px]">close</span>
                  </button>
                  <button
                    onClick={() => {
                      sendTelemetry("clicked", currentSwipeItem);
                      addFromDiscover(currentSwipeItem);
                    }}
                    className="w-16 h-16 rounded-full border-2 border-emerald-500/40 flex items-center justify-center text-emerald-400 hover:bg-emerald-500/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[28px]">add</span>
                  </button>
                </div>

                <p className="font-sans text-[10px] text-text-tertiary">
                  {discoverQueue.length} film kaldı
                </p>
              </>
            ) : (
              <div className="flex flex-col items-center py-16 gap-3">
                <span className="material-symbols-outlined text-[40px] text-text-tertiary">done_all</span>
                <p className="font-sans text-[12px] text-text-secondary">Tüm öneriler değerlendirildi.</p>
                <button
                  onClick={handleDiscover}
                  className="text-text-primary text-[12px] font-sans underline underline-offset-2 mt-1"
                >
                  Yeniden keşfet
                </button>
              </div>
            )}
          </m.div>
        )}
      </AnimatePresence>

      {/* Recommendation reason modal */}
      <RecommendationReasonModal
        open={reasonModal.open}
        onClose={() => setReasonModal({ open: false, item: null })}
        item={reasonModal.item}
        type="movie"
      />
    </div>
  );
}

// ─── Ana bileşen ──────────────────────────────────────────────────────────────
export default function CuratorMoviesView() {
  const [activeTab, setActiveTab] = useState<"archive" | "discover" | "watched" | "listed" | "keywords" | "ai" | "listeler">("archive");
  const [showImportModal, setShowImportModal] = useState(false);
  const router = useRouter();
  const { movieLibrary } = useMovieStore();

  const handleOpenDetail = (item: MovieItem) => {
    router.push(`/movies/${item.tmdbId}`);
  };

  return (
    <>
    <div className="flex flex-col px-2 sm:px-5 py-6 gap-6 pb-32">
      {/* iOS segmented tab switcher — 2 rows for 5 tabs */}
      <div className="flex flex-col gap-1 p-1 bg-surface-raised rounded-2xl">
        {/* Row 1: Arşiv · Keşfet · Anahtar Kelimeler */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab("archive")}
            className={`flex-1 py-2 rounded-xl text-[11px] font-sans font-medium transition-all duration-200 ${
              activeTab === "archive" || activeTab === "watched" || activeTab === "listed"
                ? "bg-white text-text-primary"
                : "text-text-secondary"
            }`}
            style={activeTab === "archive" || activeTab === "watched" || activeTab === "listed" ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.08)" } : {}}
          >
            Arşiv
            {movieLibrary.length > 0 && (
              <span className="ml-1 text-[9px] text-text-tertiary">({movieLibrary.filter(m => m.status !== "completed").length})</span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("discover")}
            className={`flex-1 py-2 rounded-xl text-[11px] font-sans font-medium transition-all duration-200 ${
              activeTab === "discover"
                ? "bg-white text-text-primary"
                : "text-text-secondary"
            }`}
            style={activeTab === "discover" ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.08)" } : {}}
          >
            Keşfet
          </button>
          <button
            onClick={() => setActiveTab("keywords")}
            className={`flex-1 py-2 rounded-xl text-[11px] font-sans font-medium transition-all duration-200 ${
              activeTab === "keywords"
                ? "bg-white text-text-primary"
                : "text-text-secondary"
            }`}
            style={activeTab === "keywords" ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.08)" } : {}}
          >
            Anahtar Kelimeler
          </button>
        </div>
        {/* Row 2: AI Önerisi + Listeler */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab("ai")}
            className={`flex-1 py-2 rounded-xl text-[11px] font-sans font-medium transition-all duration-200 flex items-center justify-center gap-1.5 ${
              activeTab === "ai"
                ? "bg-text-primary text-white"
                : "text-text-secondary hover:text-text-primary"
            }`}
            style={activeTab === "ai" ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.12)" } : {}}
          >
            <span className="material-symbols-outlined text-[13px]">auto_awesome</span>
            AI Önerisi
          </button>
          <button
            onClick={() => setActiveTab("listeler")}
            className={`flex-1 py-2 rounded-xl text-[11px] font-sans font-medium transition-all duration-200 flex items-center justify-center gap-1.5 ${
              activeTab === "listeler"
                ? "bg-white text-text-primary"
                : "text-text-secondary hover:text-text-primary"
            }`}
            style={activeTab === "listeler" ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.08)" } : {}}
          >
            <span className="material-symbols-outlined text-[13px]">format_list_bulleted</span>
            Listeler
          </button>
        </div>
      </div>

      {/* Tab content */}
      <AnimatePresence mode="wait">
        {activeTab === "archive" ? (
          <m.div
            key="archive"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.2 }}
          >
            <ArchiveTab onGoToWatched={() => setActiveTab("watched")} onGoToListed={() => setActiveTab("listed")} onImport={() => setShowImportModal(true)} onDetail={handleOpenDetail} />
          </m.div>
        ) : activeTab === "watched" ? (
          <m.div
            key="watched"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <WatchedTab onBack={() => setActiveTab("archive")} onDetail={handleOpenDetail} />
          </m.div>
        ) : activeTab === "listed" ? (
          <m.div
            key="listed"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <ListedTab onBack={() => setActiveTab("archive")} onDetail={handleOpenDetail} />
          </m.div>
        ) : activeTab === "discover" ? (
          <m.div
            key="discover"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <DiscoverTab onDetail={(it) => router.push(`/movies/${it.tmdbId}`)} />
          </m.div>
        ) : activeTab === "keywords" ? (
          <m.div
            key="keywords"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <KeywordsTab scope="movies" />
          </m.div>
        ) : activeTab === "ai" ? (
          <m.div
            key="ai"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
          >
            <AIDirectTab scope="movies" onDetail={handleOpenDetail} />
          </m.div>
        ) : activeTab === "listeler" ? (
          <m.div
            key="listeler"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
          >
            <CuratedListsView scope="movies" />
          </m.div>
        ) : (
          <m.div
            key="keywords-fallback"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <DiscoverTab />
          </m.div>
        )}
      </AnimatePresence>
    </div>

    <AnimatePresence>
      {showImportModal && (
        <LetterboxdImportModal onClose={() => setShowImportModal(false)} />
      )}
    </AnimatePresence>
    </>
  );
}
