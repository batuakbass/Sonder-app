"use client";

import { useState, useEffect, useCallback } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMovieStore, MovieItem } from "@/store/useMovieStore";
import { useSeriesStore, SeriesItem } from "@/store/useSeriesStore";
import DnaInsightCard from "@/components/DnaInsightCard";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG_SMALL = "https://image.tmdb.org/t/p/w185";
const TMDB_KEY = process.env.NEXT_PUBLIC_TMDB_API_KEY || "";

// ─── Favori centroid cache (Task E) ───────────────────────────────────────────
// Film detayında DnaInsightCard'a "favorilerine göre" karşılaştırması besler.
// Scope başına 1 kez çekilir; detay sheet her item için remount olduğundan
// module-level cache fetch fırtınasını önler. 5 dk TTL.
type FavCentroid = {
  centroid: Record<string, number>;
  definingAxes?: Array<{ axis: string; label: string; value: number }>;
  sourceCount?: number;
} | null;

const favCentroidCache = new Map<string, { value: FavCentroid; at: number }>();
const FAV_TTL = 5 * 60_000;

async function fetchFavCentroid(scope: "movies" | "series"): Promise<FavCentroid> {
  const hit = favCentroidCache.get(scope);
  if (hit && Date.now() - hit.at < FAV_TTL) return hit.value;
  try {
    const res = await fetch(`/api/profile/favorites?scope=${scope}`, { method: "GET" });
    if (!res.ok) {
      favCentroidCache.set(scope, { value: null, at: Date.now() });
      return null;
    }
    const data = (await res.json()) as {
      centroid: {
        centroid: Record<string, number>;
        definingAxes?: Array<{ axis: string; label: string; value: number }>;
        sourceCount?: number;
      } | null;
    };
    const value: FavCentroid = data.centroid
      ? {
          centroid: data.centroid.centroid,
          definingAxes: data.centroid.definingAxes,
          sourceCount: data.centroid.sourceCount,
        }
      : null;
    favCentroidCache.set(scope, { value, at: Date.now() });
    return value;
  } catch {
    return null;
  }
}

/** Favori değişince (FavoritesCard kaydedince) detay karşılaştırması tazelensin. */
export function invalidateFavCentroidCache(scope?: "movies" | "series") {
  if (scope) favCentroidCache.delete(scope);
  else favCentroidCache.clear();
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DetailItem {
  tmdbId: number;
  title: string;
  posterUrl?: string;
  year?: string;
  overview?: string;
}

interface TmdbCastMember {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
}

interface TmdbDetails {
  director: string | null;
  cast: TmdbCastMember[];
  voteAverage: number;
  voteCount: number;
  runtime: number | null;
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
  genres: string[];
  imdbId: string | null;
  overview: string;
  year: string;
}

interface SimilarFilm {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  vote_average: number;
}

export interface DiscoverActions {
  onAdd: () => void;
  onDismiss: () => void;
}

export interface FilmDetailSheetProps {
  open: boolean;
  onClose: () => void;
  scope: "movies" | "series";
  initial: DetailItem | null;
  /** Discover-context actions (Listeme Ekle / Geç). Sadece initial item için gösterilir. */
  discoverActions?: DiscoverActions;
}

// ─── Main sheet ───────────────────────────────────────────────────────────────

export default function FilmDetailSheet({
  open,
  onClose,
  scope,
  initial,
  discoverActions,
}: FilmDetailSheetProps) {
  const [stack, setStack] = useState<DetailItem[]>([]);

  useEffect(() => {
    if (open && initial) {
      setStack([initial]);
    } else if (!open) {
      const t = setTimeout(() => setStack([]), 320);
      return () => clearTimeout(t);
    }
  }, [open, initial?.tmdbId, initial?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = stack[stack.length - 1];
  const canGoBack = stack.length > 1;

  const handleBack = useCallback(() => {
    setStack((prev) => {
      if (prev.length > 1) return prev.slice(0, -1);
      onClose();
      return prev;
    });
  }, [onClose]);

  const handlePushSimilar = useCallback((s: SimilarFilm) => {
    setStack((prev) => [
      ...prev,
      { tmdbId: s.tmdbId, title: s.title, posterUrl: s.posterUrl, year: s.year },
    ]);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (canGoBack) handleBack();
        else onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, canGoBack, handleBack, onClose]);

  try {
    return (
      <AnimatePresence>
        {open && current && (
          <>
            <m.div
              key="fds-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="fixed inset-0 bg-black/55 backdrop-blur-sm z-[60]"
              onClick={onClose}
            />
            <div className="fixed inset-0 z-[61] pointer-events-none flex items-end justify-center md:items-center">
              <m.div
                key="fds-sheet"
                initial={{ y: "100%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: "100%", opacity: 0 }}
                transition={{ type: "spring", stiffness: 320, damping: 32 }}
                className="pointer-events-auto w-full max-w-[30rem] bg-white rounded-t-3xl md:rounded-3xl border border-border flex flex-col overflow-hidden"
                style={{
                  boxShadow: "var(--shadow-float)",
                  maxHeight: "92vh",
                  height: "92vh",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Top bar */}
                <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border flex-shrink-0">
                  <button
                    onClick={handleBack}
                    className="w-9 h-9 rounded-full bg-surface-raised flex items-center justify-center text-text-primary hover:bg-border transition-colors"
                    aria-label={canGoBack ? "Geri" : "Kapat"}
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {canGoBack ? "arrow_back" : "close"}
                    </span>
                  </button>
                  <p className="font-sans text-[10px] uppercase tracking-[0.15em] text-text-tertiary">
                    {scope === "movies" ? "Film Detayı" : "Dizi Detayı"}
                    {stack.length > 1 && (
                      <span className="ml-1.5 text-text-tertiary">· {stack.length}</span>
                    )}
                  </p>
                  <button
                    onClick={onClose}
                    className="w-9 h-9 rounded-full bg-surface-raised flex items-center justify-center text-text-primary hover:bg-border transition-colors"
                    aria-label="Kapat"
                  >
                    <span className="material-symbols-outlined text-[20px]">close</span>
                  </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden">
                  <FilmDetailContent
                    key={`${scope}-${current.tmdbId}`}
                    scope={scope}
                    item={current}
                    discoverActions={stack.length === 1 ? discoverActions : undefined}
                    onPushSimilar={handlePushSimilar}
                    onClose={onClose}
                  />
                </div>
              </m.div>
            </div>
          </>
        )}
      </AnimatePresence>
    );
  } catch (err) {
    console.error("[FilmDetailSheet] Outer render error:", err);
    return null;
  }
}

// ─── Inner content (re-mounts per stack item via key) ─────────────────────────

export function FilmDetailContent({
  scope,
  item,
  discoverActions,
  onPushSimilar,
  onClose,
}: {
  scope: "movies" | "series";
  item: DetailItem;
  discoverActions?: DiscoverActions;
  onPushSimilar?: (s: SimilarFilm) => void;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<TmdbDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [similar, setSimilar] = useState<SimilarFilm[]>([]);
  const [similarLoading, setSimilarLoading] = useState(true);
  const [favCentroid, setFavCentroid] = useState<FavCentroid>(null);

  const movieLibrary = useMovieStore((s) => s.movieLibrary);
  const seriesLibrary = useSeriesStore((s) => s.seriesLibrary);

  const libraryItem: MovieItem | SeriesItem | undefined =
    scope === "movies"
      ? movieLibrary.find((m) => m.tmdbId === item.tmdbId)
      : seriesLibrary.find((s) => s.tmdbId === item.tmdbId);

  // Favori centroid — "favorilerine göre" DNA karşılaştırması için (Task E)
  useEffect(() => {
    let cancelled = false;
    fetchFavCentroid(scope).then((c) => {
      if (!cancelled) setFavCentroid(c);
    });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  // Fetch TMDB details
  useEffect(() => {
    let cancelled = false;
    setDetailsLoading(true);
    const path = scope === "movies" ? "movie" : "tv";
    const url = `${TMDB_BASE}/${path}/${item.tmdbId}?api_key=${TMDB_KEY}&language=tr-TR&append_to_response=credits,external_ids`;

    fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(res)))
      .then((data: any) => {
        if (cancelled) return;
        const credits = data.credits || {};
        const cast: TmdbCastMember[] = (credits.cast || []).slice(0, 6).map((c: any) => ({
          id: c.id,
          name: c.name,
          character: c.character || "",
          profilePath: c.profile_path ? `${TMDB_IMG_SMALL}${c.profile_path}` : null,
        }));

        let director: string | null = null;
        if (scope === "movies") {
          const dir = (credits.crew || []).find((c: any) => c.job === "Director");
          director = dir?.name ?? null;
        } else {
          const created = (data.created_by || []) as any[];
          if (created.length > 0) {
            director = created.map((c) => c.name).slice(0, 2).join(", ");
          }
        }

        const dateField = scope === "movies" ? data.release_date : data.first_air_date;
        const year = ((dateField as string | undefined) || "").split("-")[0] || item.year || "";
        const runtime =
          scope === "movies"
            ? typeof data.runtime === "number" ? data.runtime : null
            : Array.isArray(data.episode_run_time) && data.episode_run_time.length > 0
              ? data.episode_run_time[0]
              : null;

        setDetails({
          director,
          cast,
          voteAverage: typeof data.vote_average === "number" ? data.vote_average : 0,
          voteCount: typeof data.vote_count === "number" ? data.vote_count : 0,
          runtime,
          numberOfSeasons: data.number_of_seasons,
          numberOfEpisodes: data.number_of_episodes,
          genres: ((data.genres || []) as any[]).map((g) => g.name as string),
          imdbId: data.external_ids?.imdb_id ?? data.imdb_id ?? null,
          overview: (data.overview as string) || item.overview || "",
          year,
        });
        setDetailsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setDetails(null);
        setDetailsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.tmdbId, scope, item.overview, item.year]);

  // Fetch similar films
  useEffect(() => {
    let cancelled = false;
    setSimilarLoading(true);
    const apiPath = scope === "movies" ? "/api/movies/similar" : "/api/series/similar";

    fetch(apiPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tmdbIds: [item.tmdbId], limit: 12 }),
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(res)))
      .then((data: any) => {
        if (cancelled) return;
        const items = (data.items || []) as SimilarFilm[];
        setSimilar(items);
        setSimilarLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setSimilar([]);
        setSimilarLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.tmdbId, scope]);

  // Display fallbacks
  const displayPoster = item.posterUrl || libraryItem?.posterUrl || "";
  const displayYear = details?.year || item.year || libraryItem?.year || "";
  const displayOverview = details?.overview || item.overview || libraryItem?.overview || "";
  const displayRating = details?.voteAverage ?? 0;

  try {
    return (
      <div className="flex flex-col gap-5 px-5 pt-5 pb-8">
        {/* Hero: poster + IMDb */}
        <div className="flex flex-col items-center gap-3">
          <div
            className="relative w-[150px] aspect-[2/3] rounded-2xl overflow-hidden bg-surface-raised"
            style={{ boxShadow: "var(--shadow-float)" }}
          >
            {displayPoster ? (
              <img src={displayPoster} alt={item.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-text-tertiary text-[11px] p-3 text-center">
                {item.title}
              </div>
            )}
            {displayRating > 0 && (
              <div className="absolute top-2 right-2 bg-gradient-to-br from-amber-400 to-amber-500 px-2 py-1 rounded-lg shadow-md flex items-center gap-1">
                <span
                  className="material-symbols-outlined text-white text-[12px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  star
                </span>
                <span className="font-sans text-[11px] font-bold text-white">
                  {displayRating.toFixed(1)}
                </span>
              </div>
            )}
            {libraryItem?.rating && libraryItem.status === "completed" && (
              <div className="absolute bottom-2 left-2 bg-emerald-500 px-2 py-1 rounded-lg shadow-md">
                <span className="font-sans text-[10px] font-bold text-white">
                  Senin: {libraryItem.rating}/10
                </span>
              </div>
            )}
          </div>

          <div className="text-center px-2">
            <h2 className="font-sans text-[20px] font-bold text-text-primary leading-tight">
              {item.title}
            </h2>
            <div className="flex items-center justify-center gap-2 mt-1 text-[11px] font-sans text-text-secondary flex-wrap">
              {displayYear && <span>{displayYear}</span>}
              {details?.runtime ? (
                <>
                  <span className="w-1 h-1 rounded-full bg-[#D1D5DB]" />
                  <span>{details.runtime} dk</span>
                </>
              ) : null}
              {scope === "series" && details?.numberOfSeasons ? (
                <>
                  <span className="w-1 h-1 rounded-full bg-[#D1D5DB]" />
                  <span>{details.numberOfSeasons} sezon</span>
                </>
              ) : null}
              {details?.voteCount ? (
                <>
                  <span className="w-1 h-1 rounded-full bg-[#D1D5DB]" />
                  <span>{details.voteCount.toLocaleString("tr-TR")} oy</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Action row */}
        <ActionRow
          scope={scope}
          item={item}
          libraryItem={libraryItem}
          discoverActions={discoverActions}
          onAfterAction={onClose}
        />

        {/* DNA card (if library item has DNA) */}
        {libraryItem?.dna && (
          <div>
            <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-2">
              Film DNA
            </p>
            <DnaInsightCard
              dna={libraryItem.dna}
              type={scope === "movies" ? "movie" : "series"}
              title="DNA Detayı"
              compact
              favoriteComparison={favCentroid}
            />
          </div>
        )}

        {/* Director + cast */}
        {(details?.director || (details?.cast.length ?? 0) > 0) && (
          <div className="flex flex-col gap-3">
            {details?.director && (
              <div>
                <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-1">
                  {scope === "movies" ? "Yönetmen" : "Yaratıcı"}
                </p>
                <p className="font-sans text-[13px] text-text-primary font-medium">
                  {details.director}
                </p>
              </div>
            )}
            {details && details.cast.length > 0 && (
              <div>
                <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-2">
                  Başroller
                </p>
                <div className="flex gap-3 overflow-x-auto [&::-webkit-scrollbar]:hidden -mx-1 px-1 pb-1">
                  {details.cast.map((c) => (
                    <div
                      key={c.id}
                      className="flex-shrink-0 flex flex-col items-center gap-1 w-[64px]"
                      title={c.character || c.name}
                    >
                      {c.profilePath ? (
                        <img
                          src={c.profilePath}
                          alt={c.name}
                          className="w-14 h-14 rounded-full object-cover bg-surface-raised"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-surface-raised flex items-center justify-center text-text-tertiary text-[11px] font-medium">
                          {c.name
                            ? c.name
                                .split(" ")
                                .map((w) => w[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase()
                            : "Cast"}
                        </div>
                      )}
                      <p className="font-sans text-[10px] text-text-primary font-medium text-center leading-tight line-clamp-2">
                        {c.name}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Genres */}
        {details && details.genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {details.genres.map((g) => (
              <span
                key={g}
                className="px-2.5 py-1 rounded-full bg-surface-raised border border-border text-[10px] text-text-primary font-sans"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        {/* Overview */}
        {displayOverview && (
          <div>
            <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-2">
              Özet
            </p>
            <p className="font-sans text-[12px] text-text-primary leading-relaxed whitespace-pre-line">
              {displayOverview}
            </p>
          </div>
        )}

        {/* IMDb deep link */}
        {details?.imdbId && (
          <a
            href={`https://www.imdb.com/title/${details.imdbId}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 self-start px-3 py-1.5 rounded-lg border border-border bg-white hover:bg-bg transition-colors"
          >
            <span className="font-sans text-[10px] font-bold text-[#F5C518]">IMDb</span>
            <span className="font-sans text-[10px] text-text-secondary">sayfasında aç</span>
            <span className="material-symbols-outlined text-[12px] text-text-tertiary">
              open_in_new
            </span>
          </a>
        )}

        {/* Loading placeholder for details */}
        {detailsLoading && !details && (
          <div className="flex justify-center py-4">
            <span className="material-symbols-outlined text-text-tertiary animate-spin text-[20px]">
              progress_activity
            </span>
          </div>
        )}

        {/* Similar films */}
        <div className="pt-4 border-t border-border">
          <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-3">
            Benzer {scope === "movies" ? "Filmler" : "Diziler"}
          </p>
          {similarLoading ? (
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div
                  key={i}
                  className="aspect-[2/3] rounded-lg bg-surface-raised animate-pulse"
                />
              ))}
            </div>
          ) : similar.length === 0 ? (
            <p className="font-sans text-[11px] text-text-tertiary py-2 text-center">
              Benzer içerik bulunamadı.
            </p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {similar.map((s) => (
                <button
                  key={s.tmdbId}
                  onClick={() => onPushSimilar?.(s)}
                  className="group relative rounded-lg overflow-hidden bg-surface-raised aspect-[2/3]"
                  aria-label={`${s.title} detaylarını aç`}
                >
                  {s.posterUrl ? (
                    <img
                      src={s.posterUrl}
                      alt={s.title}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-text-tertiary text-[9px] p-1 text-center">
                      {s.title}
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                  <div className="absolute inset-x-0 bottom-0 p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <p className="text-[8px] text-white font-medium line-clamp-2 leading-tight">
                      {s.title}
                    </p>
                  </div>
                  {s.vote_average > 0 && (
                    <div className="absolute top-1 right-1 bg-black/55 backdrop-blur-sm px-1 py-0.5 rounded text-[8px] text-white font-semibold flex items-center gap-0.5">
                      <span
                        className="material-symbols-outlined text-[8px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        star
                      </span>
                      {s.vote_average.toFixed(1)}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  } catch (err) {
    console.error("[FilmDetailContent] Inner render error:", err);
    return (
      <div className="p-5 text-center flex flex-col gap-2">
        <span className="material-symbols-outlined text-rose-500 text-[32px] mx-auto">error</span>
        <p className="font-sans text-[13px] font-bold text-text-primary">Bir hata oluştu</p>
        <p className="font-sans text-[11px] text-text-secondary max-w-[280px] mx-auto leading-relaxed">
          Detaylar yüklenirken bir render hatası oluştu. Lütfen konsol loglarını kontrol edin.
        </p>
        <p className="text-[10px] text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2 font-mono whitespace-pre-wrap text-left mt-2">
          {(err as Error)?.stack || String(err)}
        </p>
      </div>
    );
  }
}

// ─── Action row ───────────────────────────────────────────────────────────────

function ActionRow({
  scope,
  item,
  libraryItem,
  discoverActions,
  onAfterAction,
}: {
  scope: "movies" | "series";
  item: DetailItem;
  libraryItem: MovieItem | SeriesItem | undefined;
  discoverActions?: DiscoverActions;
  onAfterAction: () => void;
}) {
  const movieAddMovie = useMovieStore((s) => s.addMovie);
  const movieUpdateStatus = useMovieStore((s) => s.updateMovieStatus);
  const movieRate = useMovieStore((s) => s.rateMovie);
  const movieRemove = useMovieStore((s) => s.removeMovie);

  const seriesAddSeries = useSeriesStore((s) => s.addSeries);
  const seriesUpdateStatus = useSeriesStore((s) => s.updateSeriesStatus);
  const seriesRate = useSeriesStore((s) => s.rateSeries);
  const seriesRemove = useSeriesStore((s) => s.removeSeries);

  const updateStatus = scope === "movies" ? movieUpdateStatus : seriesUpdateStatus;
  const rateItem = scope === "movies" ? movieRate : seriesRate;
  const removeItem = scope === "movies" ? movieRemove : seriesRemove;
  const addItem = scope === "movies" ? movieAddMovie : seriesAddSeries;

  if (libraryItem) {
    return (
      <LibraryActions
        item={libraryItem}
        scope={scope}
        updateStatus={updateStatus}
        rateItem={rateItem}
        removeItem={removeItem}
        onAfterAction={onAfterAction}
      />
    );
  }

  if (discoverActions) {
    return (
      <div className="flex gap-2">
        <button
          onClick={discoverActions.onAdd}
          className="flex-1 py-2.5 bg-text-primary hover:bg-black text-white rounded-xl text-[11px] font-sans font-semibold uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[15px]">add</span>
          Listeme Ekle
        </button>
        <button
          onClick={discoverActions.onDismiss}
          className="px-4 py-2.5 border border-border text-text-secondary hover:text-text-primary hover:border-[#9CA3AF]/40 rounded-xl text-[11px] font-sans uppercase tracking-wider transition-colors"
        >
          Geç
        </button>
      </div>
    );
  }

  // Generic add (recursive similar films)
  return (
    <button
      onClick={async () => {
        await addItem({
          tmdbId: item.tmdbId,
          title: item.title,
          posterUrl: item.posterUrl ?? "",
          year: item.year ?? "",
          overview: item.overview ?? "",
          status: "backlog",
        });
      }}
      className="w-full py-2.5 bg-text-primary hover:bg-black text-white rounded-xl text-[11px] font-sans font-semibold uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5"
    >
      <span className="material-symbols-outlined text-[15px]">add</span>
      Listeme Ekle
    </button>
  );
}

function LibraryActions({
  item,
  scope,
  updateStatus,
  rateItem,
  removeItem,
  onAfterAction,
}: {
  item: MovieItem | SeriesItem;
  scope: "movies" | "series";
  updateStatus: (id: string, status: "backlog" | "in_progress" | "completed") => Promise<void>;
  rateItem: (id: string, rating: number) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  onAfterAction: () => void;
}) {
  const analyzeMovie = useMovieStore((s) => s.analyzeMovieDNA);
  const analyzeSeries = useSeriesStore((s) => s.analyzeSeriesDNA);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setAnalyzeError(null);
    const fn = scope === "movies" ? analyzeMovie : analyzeSeries;
    const result = await fn(item.id, item.tmdbId, item.title);
    setAnalyzing(false);
    if (!result.success) setAnalyzeError(result.error || "Hata");
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {item.status === "backlog" && (
          <button
            onClick={() => updateStatus(item.id, "in_progress")}
            className="flex-1 py-2.5 bg-surface-raised hover:bg-border text-text-primary rounded-xl text-[11px] font-sans font-medium uppercase tracking-wider transition-colors"
          >
            İzleniyor
          </button>
        )}
        {item.status !== "completed" && (
          <button
            onClick={() => updateStatus(item.id, "completed")}
            className="flex-1 py-2.5 bg-text-primary hover:bg-black text-white rounded-xl text-[11px] font-sans font-semibold uppercase tracking-wider transition-colors"
          >
            İzlendi
          </button>
        )}
        {item.status === "completed" && (
          <button
            onClick={() => updateStatus(item.id, "in_progress")}
            className="flex-1 py-2.5 bg-surface-raised hover:bg-border text-text-primary rounded-xl text-[11px] font-sans font-medium uppercase tracking-wider transition-colors"
          >
            Yeniden İzliyorum
          </button>
        )}
        <button
          onClick={async () => {
            await removeItem(item.id);
            onAfterAction();
          }}
          className="px-3 py-2.5 border border-rose-200 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors"
          aria-label="Kütüphaneden kaldır"
        >
          <span className="material-symbols-outlined text-[16px]">delete</span>
        </button>
      </div>

      {item.status === "completed" && (
        <div className="bg-bg border border-border rounded-xl p-2.5">
          <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-tertiary mb-1.5 text-center">
            Puanın {item.rating ? `(${item.rating}/10)` : ""}
          </p>
          <div className="flex gap-0.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
              const active = (item.rating || 0) >= n;
              const color = n >= 8 ? "bg-emerald-500" : n >= 5 ? "bg-amber-400" : "bg-rose-400";
              return (
                <button
                  key={n}
                  onClick={() => rateItem(item.id, n)}
                  className={`flex-1 py-1.5 rounded text-[10px] font-medium font-sans transition-all ${
                    active
                      ? `${color} text-white`
                      : "bg-white text-text-tertiary hover:text-text-primary border border-border"
                  }`}
                  aria-label={`${n}/10`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
