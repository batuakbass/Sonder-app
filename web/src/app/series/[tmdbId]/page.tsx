/**
 * Series detail page — server component (Next.js App Router).
 * Wave 11: minimal implementation.
 *
 * Sections:
 *  1. Poster + title + meta (year, genres, seasons, rating)
 *  2. "Hakkında" — Wikipedia summary (first 2 paragraphs, 72h cache)
 *  3. "Benzer Diziler" — TMDB recommendations + similar
 *  4. DNA Insight — user DNA-based insight placeholder
 */

import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { getWikipediaSummary } from "@/lib/external/wikipedia";
import { getSeriesRecommendations, getSeriesSimilar } from "@/lib/external/tmdb";

const TMDB_KEY = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY || "";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
const TMDB_IMG_LARGE = "https://image.tmdb.org/t/p/w780";
const TMDB_BASE = "https://api.themoviedb.org/3";

// Genre map (TMDB TV genre IDs)
const GENRE_MAP: Record<number, string> = {
  10759: "Aksiyon & Macera",
  16: "Animasyon",
  35: "Komedi",
  80: "Suç",
  99: "Belgesel",
  18: "Drama",
  10751: "Aile",
  10762: "Çocuk",
  9648: "Gizem",
  10763: "Haber",
  10764: "Reality",
  10765: "Bilim Kurgu & Fantezi",
  10766: "Soap",
  10767: "Talk Show",
  10768: "Savaş & Politika",
  37: "Western",
};

interface TmdbSeriesDetail {
  id: number;
  name: string;
  original_name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string;
  number_of_seasons: number | null;
  number_of_episodes: number | null;
  vote_average: number;
  vote_count: number;
  genres: Array<{ id: number; name: string }>;
  status: string;
  tagline: string | null;
}

async function fetchSeriesDetail(tmdbId: number): Promise<TmdbSeriesDetail | null> {
  if (!TMDB_KEY) return null;
  try {
    const res = await fetch(
      `${TMDB_BASE}/tv/${tmdbId}?api_key=${TMDB_KEY}&language=tr-TR`,
      { next: { revalidate: 86400 } }
    );
    if (!res.ok) return null;
    return res.json() as Promise<TmdbSeriesDetail>;
  } catch {
    return null;
  }
}

interface PageProps {
  params: Promise<{ tmdbId: string }>;
}

export default async function SeriesDetailPage({ params }: PageProps) {
  const { tmdbId: tmdbIdStr } = await params;
  const tmdbId = parseInt(tmdbIdStr, 10);
  if (isNaN(tmdbId) || tmdbId <= 0) notFound();

  // Parallel data fetching
  const [series, recommendations, similar] = await Promise.all([
    fetchSeriesDetail(tmdbId),
    getSeriesRecommendations(tmdbId, 1).catch(() => []),
    getSeriesSimilar(tmdbId, 1).catch(() => []),
  ]);

  if (!series) notFound();

  // Wikipedia summary (use English name for better match)
  const wikiTitle = series.original_name || series.name;
  const wikiSummary = await getWikipediaSummary(wikiTitle).catch(() => null);

  const year = series.first_air_date?.split("-")[0] || "";
  const genres = series.genres?.map((g) => GENRE_MAP[g.id] || g.name).filter(Boolean);
  const posterUrl = series.poster_path ? `${TMDB_IMG}${series.poster_path}` : null;
  const backdropUrl = series.backdrop_path ? `${TMDB_IMG_LARGE}${series.backdrop_path}` : null;
  const rating = series.vote_average ? series.vote_average.toFixed(1) : null;
  const seasons = series.number_of_seasons
    ? `${series.number_of_seasons} Sezon`
    : null;

  // Merge and dedup similar series
  const seenIds = new Set<number>([tmdbId]);
  const relatedSeries = [...recommendations, ...similar].filter((item) => {
    if (seenIds.has(item.id) || !item.poster_path) return false;
    seenIds.add(item.id);
    return true;
  }).slice(0, 8);

  return (
    <div className="min-h-screen bg-bg text-text-primary">
      {/* Backdrop */}
      {backdropUrl && (
        <div className="relative w-full h-56 md:h-80 overflow-hidden">
          <Image
            src={backdropUrl}
            alt={series.name}
            fill
            className="object-cover opacity-50"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-bg/40 to-bg" />
        </div>
      )}

      <div className="max-w-3xl mx-auto px-4 pb-16 -mt-16 relative z-10">
        {/* Back link */}
        <div className="pt-4 pb-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Geri
          </Link>
        </div>

        {/* ─── Section 1: Poster + Title + Meta ─────────────────────────── */}
        <div className="flex gap-4 mt-2">
          {posterUrl && (
            <div className="flex-shrink-0 w-32 md:w-40 rounded-xl overflow-hidden" style={{ boxShadow: "var(--shadow-float)" }}>
              <Image
                src={posterUrl}
                alt={series.name}
                width={160}
                height={240}
                className="object-cover w-full h-auto"
              />
            </div>
          )}
          <div className="flex flex-col justify-end py-1 gap-1">
            <h1 className="font-semibold text-xl leading-tight text-text-primary">{series.name}</h1>
            {series.tagline && (
              <p className="text-xs text-text-tertiary italic">{series.tagline}</p>
            )}
            <div className="flex flex-wrap gap-2 mt-1">
              {year && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">{year}</span>
              )}
              {seasons && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">{seasons}</span>
              )}
              {rating && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">
                  ★ {rating}
                </span>
              )}
            </div>
            {genres.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {genres.map((g) => (
                  <span
                    key={g}
                    className="text-[10px] bg-surface-hover text-text-tertiary rounded px-1.5 py-0.5"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ─── Section 2: Hakkında (Wikipedia) ──────────────────────────── */}
        {(wikiSummary || series.overview) && (
          <div className="mt-6">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-2">
              Hakkında
            </h2>
            {wikiSummary ? (
              <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-line">
                {wikiSummary}
              </p>
            ) : (
              <p className="text-sm text-text-secondary leading-relaxed">{series.overview}</p>
            )}
          </div>
        )}

        {/* ─── Section 3: Benzer Diziler ─────────────────────────────────── */}
        {relatedSeries.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
              Benzer Diziler
            </h2>
            <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide [&::-webkit-scrollbar]:hidden">
              {relatedSeries.map((show) => (
                <Link
                  key={show.id}
                  href={`/series/${show.id}`}
                  className="flex-shrink-0 w-24 group"
                >
                  <div className="relative w-24 h-36 rounded-lg overflow-hidden bg-surface-raised">
                    <Image
                      src={`${TMDB_IMG}${show.poster_path}`}
                      alt={show.title}
                      fill
                      className="object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  </div>
                  <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">
                    {show.title}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* ─── Section 4: DNA Insight ────────────────────────────────────── */}
        <div className="mt-8">
          <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
            DNA Uyumu
          </h2>
          <div className="rounded-xl border border-border bg-surface px-4 py-3">
            <p className="text-xs text-text-secondary leading-relaxed">
              DNA&apos;n henüz bu dizi için analiz edilmedi. Dizi kütüphanene ekle ve DNA analizini
              başlat.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
