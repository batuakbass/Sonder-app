/**
 * Movie detail page — server component (Next.js App Router).
 *
 * Sections:
 *  1. Backdrop hero (full-bleed)
 *  2. Poster + title (TR + original EN) + meta + IMDb link
 *  3. Hakkında (TMDB overview, TR/EN switchable via tab)
 *  4. Yönetmen + Başroller (clickable to /people/[id])
 *  5. Benzer Filmler — embedding-based similar API (more consistent)
 *  6. DNA Uyumu placeholder
 */

import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import DnaCompatibilityCard from "@/components/DnaCompatibilityCard";
import LibraryAddButton from "@/components/LibraryAddButton";
import BackButton from "@/components/BackButton";
import MdbInsightsCard from "@/components/MdbInsightsCard";

const TMDB_KEY = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY || "";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
const TMDB_IMG_LARGE = "https://image.tmdb.org/t/p/w1280";
const TMDB_IMG_SMALL = "https://image.tmdb.org/t/p/w185";
const TMDB_BASE = "https://api.themoviedb.org/3";

// Genre map (TMDB movie genre IDs)
const GENRE_MAP: Record<number, string> = {
  28: "Aksiyon", 12: "Macera", 16: "Animasyon", 35: "Komedi", 80: "Suç",
  99: "Belgesel", 18: "Drama", 10751: "Aile", 14: "Fantezi", 36: "Tarih",
  27: "Korku", 10402: "Müzik", 9648: "Gizem", 10749: "Romantik",
  878: "Bilim Kurgu", 10770: "TV Film", 53: "Gerilim", 10752: "Savaş", 37: "Western",
};

interface CastMember {
  id: number;
  name: string;
  character: string;
  profile_path: string | null;
  order: number;
}

interface CrewMember {
  id: number;
  name: string;
  job: string;
  profile_path: string | null;
}

interface TmdbMovieDetail {
  id: number;
  title: string;
  original_title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  runtime: number | null;
  vote_average: number;
  vote_count: number;
  genres: Array<{ id: number; name: string }>;
  status: string;
  tagline: string | null;
  credits?: { cast: CastMember[]; crew: CrewMember[] };
  external_ids?: { imdb_id: string | null };
}

interface SimilarMovie {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  vote_average?: number;
}

async function fetchMovieDetail(tmdbId: number): Promise<TmdbMovieDetail | null> {
  if (!TMDB_KEY) return null;
  try {
    const res = await fetch(
      `${TMDB_BASE}/movie/${tmdbId}?api_key=${TMDB_KEY}&language=tr-TR&append_to_response=credits,external_ids`,
      { next: { revalidate: 86400 } }
    );
    if (!res.ok) return null;
    return res.json() as Promise<TmdbMovieDetail>;
  } catch {
    return null;
  }
}

/** TMDB recommendations + similar merged. No auth needed — works in SSR. */
async function fetchSimilar(tmdbId: number): Promise<SimilarMovie[]> {
  if (!TMDB_KEY) return [];
  try {
    const [recRes, simRes] = await Promise.all([
      fetch(
        `${TMDB_BASE}/movie/${tmdbId}/recommendations?api_key=${TMDB_KEY}&language=tr-TR&page=1`,
        { next: { revalidate: 86400 } }
      ),
      fetch(
        `${TMDB_BASE}/movie/${tmdbId}/similar?api_key=${TMDB_KEY}&language=tr-TR&page=1`,
        { next: { revalidate: 86400 } }
      ),
    ]);

    const [recData, simData] = await Promise.all([
      recRes.ok ? recRes.json() : { results: [] },
      simRes.ok ? simRes.json() : { results: [] },
    ]);

    type TmdbRec = {
      id: number;
      title: string;
      original_title?: string;
      poster_path: string | null;
      release_date?: string;
      vote_average: number;
      vote_count: number;
      popularity: number;
    };

    // Merge + dedup + sort by popularity (recommendations önce)
    const seen = new Set<number>([tmdbId]);
    const merged = [...(recData.results || []), ...(simData.results || [])]
      .filter((m: TmdbRec) => {
        if (seen.has(m.id) || !m.poster_path || (m.vote_count || 0) < 50) return false;
        seen.add(m.id);
        return true;
      })
      .sort((a: TmdbRec, b: TmdbRec) => (b.popularity || 0) - (a.popularity || 0))
      .slice(0, 10);

    return merged.map((m: TmdbRec) => ({
      tmdbId: m.id,
      title: m.title || m.original_title || "",
      posterUrl: `${TMDB_IMG}${m.poster_path}`,
      year: (m.release_date || "").split("-")[0] || "",
      vote_average: m.vote_average,
    }));
  } catch {
    return [];
  }
}

interface PageProps {
  params: Promise<{ tmdbId: string }>;
}

export default async function MovieDetailPage({ params }: PageProps) {
  const { tmdbId: tmdbIdStr } = await params;
  const tmdbId = parseInt(tmdbIdStr, 10);
  if (isNaN(tmdbId) || tmdbId <= 0) notFound();

  // Parallel data fetching — Wikipedia kaldırıldı (disambiguation sorunu + token tasarrufu)
  const [movie, similar] = await Promise.all([
    fetchMovieDetail(tmdbId),
    fetchSimilar(tmdbId),
  ]);

  if (!movie) notFound();

  const year = movie.release_date?.split("-")[0] || "";
  const genres = movie.genres?.map((g) => GENRE_MAP[g.id] || g.name).filter(Boolean);
  const posterUrl = movie.poster_path ? `${TMDB_IMG}${movie.poster_path}` : null;
  const backdropUrl = movie.backdrop_path ? `${TMDB_IMG_LARGE}${movie.backdrop_path}` : null;
  const rating = movie.vote_average ? movie.vote_average.toFixed(1) : null;
  const runtime = movie.runtime
    ? `${Math.floor(movie.runtime / 60)}s ${movie.runtime % 60}dk`
    : null;
  const imdbId = movie.external_ids?.imdb_id ?? null;
  const titleDiffers = movie.original_title && movie.original_title !== movie.title;

  // Extract director + top 6 cast
  const director = movie.credits?.crew.find((c) => c.job === "Director") || null;
  const cast = (movie.credits?.cast || []).slice(0, 8);

  return (
    <div className="min-h-screen bg-bg text-text-primary">
      {/* Backdrop — daha cesur opacity + yumuşak gradient */}
      {backdropUrl && (
        <div className="relative w-full h-72 md:h-[28rem] overflow-hidden">
          <Image
            src={backdropUrl}
            alt={movie.title}
            fill
            className="object-cover opacity-80"
            priority
          />
          {/* Yumuşak alttan gradient — backdrop daha öne çıksın */}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-bg/20 to-bg" />
          {/* Yan kenar vinyet — premium his */}
          <div className="absolute inset-0 bg-gradient-to-r from-bg/30 via-transparent to-bg/30" />
        </div>
      )}

      <div className="max-w-3xl mx-auto px-4 pb-16 -mt-24 md:-mt-32 relative z-10">
        {/* Back link — bir önceki ekrana döner (eskiden hep ana sayfaya atıyordu) */}
        <div className="pt-4 pb-2">
          <BackButton />
        </div>

        {/* ─── Section 1: Poster + Title + Meta ─────────────────────────── */}
        <div className="flex gap-4 mt-2">
          {posterUrl && (
            <div className="flex-shrink-0 w-32 md:w-44 rounded-xl overflow-hidden" style={{ boxShadow: "var(--shadow-float)" }}>
              <Image
                src={posterUrl}
                alt={movie.title}
                width={176}
                height={264}
                className="object-cover w-full h-auto"
              />
            </div>
          )}
          <div className="flex flex-col justify-end py-1 gap-1.5 min-w-0">
            <h1 className="font-semibold text-xl md:text-2xl leading-tight text-text-primary">
              {movie.title}
            </h1>
            {titleDiffers && (
              <p className="text-xs text-text-tertiary italic">{movie.original_title}</p>
            )}
            {movie.tagline && (
              <p className="text-xs text-text-tertiary italic">{movie.tagline}</p>
            )}
            <div className="flex flex-wrap gap-2 mt-1">
              {year && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">{year}</span>
              )}
              {runtime && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">{runtime}</span>
              )}
              {rating && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">
                  ★ {rating}
                </span>
              )}
              {imdbId && (
                <a
                  href={`https://www.imdb.com/title/${imdbId}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs bg-accent-yellow/15 text-accent-yellow hover:bg-accent-yellow/25 rounded px-2 py-0.5 transition-colors font-medium"
                >
                  IMDb ↗
                </a>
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
            <div className="mt-3">
              <LibraryAddButton
                scope="movies"
                tmdbId={tmdbId}
                title={movie.title}
                posterUrl={posterUrl || ""}
                year={year}
                overview={movie.overview || ""}
                variant="lg"
              />
            </div>
          </div>
        </div>

        {/* ─── Section 2: Hakkında — TMDB overview (Wikipedia kaldırıldı) ── */}
        {movie.overview && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-2">
              Hakkında
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed">{movie.overview}</p>
          </div>
        )}

        {/* ─── Section 3: Yönetmen ─────────────────────────────────────── */}
        {director && (
          <div className="mt-6">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-2">
              Yönetmen
            </h2>
            <Link
              href={`/people/tmdb/${director.id}`}
              className="inline-flex items-center gap-2 group"
            >
              {director.profile_path ? (
                <Image
                  src={`${TMDB_IMG_SMALL}${director.profile_path}`}
                  alt={director.name}
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-full object-cover bg-surface-raised"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-surface-raised flex items-center justify-center text-text-tertiary text-[10px]">
                  {director.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                </div>
              )}
              <span className="text-sm text-text-primary group-hover:text-accent-blue transition-colors">
                {director.name}
              </span>
            </Link>
          </div>
        )}

        {/* ─── Section 4: Başroller ───────────────────────────────────── */}
        {cast.length > 0 && (
          <div className="mt-6">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
              Başroller
            </h2>
            <div className="flex gap-3 overflow-x-auto pb-2 [&::-webkit-scrollbar]:hidden -mx-1 px-1">
              {cast.map((c) => (
                <Link
                  key={c.id}
                  href={`/people/tmdb/${c.id}`}
                  className="flex-shrink-0 flex flex-col items-center gap-1 w-[68px] group"
                  title={c.character || c.name}
                >
                  {c.profile_path ? (
                    <Image
                      src={`${TMDB_IMG_SMALL}${c.profile_path}`}
                      alt={c.name}
                      width={56}
                      height={56}
                      className="w-14 h-14 rounded-full object-cover bg-surface-raised group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-surface-raised flex items-center justify-center text-text-tertiary text-[11px] font-medium">
                      {c.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                    </div>
                  )}
                  <p className="text-[11px] text-text-primary text-center leading-tight line-clamp-2 group-hover:text-accent-blue transition-colors">
                    {c.name}
                  </p>
                  {c.character && (
                    <p className="text-[9px] text-text-tertiary text-center leading-tight line-clamp-1">
                      {c.character}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* ─── Section 5: Benzer Filmler — embedding-based ─────────────── */}
        {similar.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
              Benzer Filmler
            </h2>
            <div className="flex gap-3 overflow-x-auto pb-2 [&::-webkit-scrollbar]:hidden">
              {similar.map((film) => (
                <div key={film.tmdbId} className="flex-shrink-0 w-24 group relative">
                  <Link href={`/movies/${film.tmdbId}`} className="block">
                    <div className="relative w-24 h-36 rounded-lg overflow-hidden bg-surface-raised">
                      {film.posterUrl && (
                        <Image
                          src={film.posterUrl}
                          alt={film.title}
                          fill
                          className="object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      )}
                    </div>
                    <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">
                      {film.title}
                    </p>
                  </Link>
                  <LibraryAddButton
                    scope="movies"
                    tmdbId={film.tmdbId}
                    title={film.title}
                    posterUrl={film.posterUrl}
                    year={film.year}
                    variant="sm"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ─── MDBList: Çoklu-platform puanlar + dahil olduğu listeler ─── */}
        <div className="mt-8">
          <MdbInsightsCard tmdbId={tmdbId} scope="movies" />
        </div>

        {/* ─── Section 6: DNA Uyumu ─────────────────────────────────── */}
        <div className="mt-8">
          <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
            DNA Uyumu
          </h2>
          <DnaCompatibilityCard tmdbId={tmdbId} scope="movies" />
        </div>
      </div>
    </div>
  );
}
