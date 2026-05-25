import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// ── Shared server client (read-only) ─────────────────────────────────────────
async function makeSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export interface PersonOverlap {
  watchedMovies: Array<{ tmdbId: number; userRating: number | null; title: string | null }>;
  watchedSeries: Array<{ tmdbId: number; userRating: number | null; title: string | null }>;
  watchedCount: number;
  avgUserRating: number | null;
  topRatedWork: {
    tmdbId: number;
    scope: "movies" | "series";
    rating: number;
    title: string | null;
  } | null;
}

/**
 * Kullanıcının `movies` + `series` tablolarındaki kişisel kütüphanesinde
 * verilen TMDB ID listeleriyle örtüşen kayıtları çeker.
 *
 * "İzlenen" tanımı: status === 'completed' (backlog / in_progress sayılmaz).
 */
export async function getUserPersonOverlap(
  userId: string,
  movieTmdbIds: number[],
  seriesTmdbIds: number[],
): Promise<PersonOverlap> {
  const empty: PersonOverlap = {
    watchedMovies: [],
    watchedSeries: [],
    watchedCount: 0,
    avgUserRating: null,
    topRatedWork: null,
  };

  const movies = dedupe(movieTmdbIds).slice(0, 300);
  const series = dedupe(seriesTmdbIds).slice(0, 300);
  if (movies.length === 0 && series.length === 0) return empty;

  const supabase = await makeSupabase();

  const [moviesRes, seriesRes] = await Promise.all([
    movies.length > 0
      ? supabase
          .from("movies")
          .select("tmdb_id, rating, status, title")
          .eq("user_id", userId)
          .eq("status", "completed")
          .in("tmdb_id", movies)
      : Promise.resolve({ data: [], error: null }),
    series.length > 0
      ? supabase
          .from("series")
          .select("tmdb_id, rating, status, title")
          .eq("user_id", userId)
          .eq("status", "completed")
          .in("tmdb_id", series)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (moviesRes.error || seriesRes.error) return empty;

  const movieRows = (moviesRes.data ?? []) as Array<{
    tmdb_id: number;
    rating: number | null;
    status: string;
    title: string | null;
  }>;
  const seriesRows = (seriesRes.data ?? []) as Array<{
    tmdb_id: number;
    rating: number | null;
    status: string;
    title: string | null;
  }>;

  const watchedMovies = movieRows.map((r) => ({
    tmdbId: r.tmdb_id,
    userRating: r.rating,
    title: r.title,
  }));
  const watchedSeries = seriesRows.map((r) => ({
    tmdbId: r.tmdb_id,
    userRating: r.rating,
    title: r.title,
  }));

  const ratings = [...movieRows, ...seriesRows]
    .map((r) => r.rating)
    .filter((v): v is number => v !== null);

  const avgUserRating =
    ratings.length > 0
      ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
      : null;

  let topRatedWork: PersonOverlap["topRatedWork"] = null;
  for (const r of movieRows) {
    if (r.rating !== null && (topRatedWork === null || r.rating > topRatedWork.rating)) {
      topRatedWork = { tmdbId: r.tmdb_id, scope: "movies", rating: r.rating, title: r.title };
    }
  }
  for (const r of seriesRows) {
    if (r.rating !== null && (topRatedWork === null || r.rating > topRatedWork.rating)) {
      topRatedWork = { tmdbId: r.tmdb_id, scope: "series", rating: r.rating, title: r.title };
    }
  }

  return {
    watchedMovies,
    watchedSeries,
    watchedCount: watchedMovies.length + watchedSeries.length,
    avgUserRating,
    topRatedWork,
  };
}

function dedupe(arr: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of arr) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────

export interface PersonDnaAffinity {
  hasSignature: boolean;
  matchPercent: number | null;
}

function cosineSimilarity(a: Record<string, number>, b: Record<string, number>): number {
  const keys = Object.keys(a).filter((k) => k in b);
  if (keys.length === 0) return 0;
  const dot = keys.reduce((s, k) => s + a[k] * b[k], 0);
  const magA = Math.sqrt(Object.values(a).reduce((s, v) => s + v * v, 0));
  const magB = Math.sqrt(Object.values(b).reduce((s, v) => s + v * v, 0));
  if (magA === 0 || magB === 0) return 0;
  return dot / (magA * magB);
}

export async function getPersonDnaAffinity(
  userId: string,
  personExtId: string,
  scope: "movies" | "series",
): Promise<PersonDnaAffinity> {
  const supabase = await makeSupabase();

  const [sigResult, dnaResult] = await Promise.all([
    supabase
      .from("person_signature")
      .select("signature")
      .eq("person_ext_id", personExtId)
      .in("person_type", ["director", "artist"])
      .maybeSingle(),
    supabase
      .from("user_aggregate_dna")
      .select("axes")
      .eq("user_id", userId)
      .eq("scope", scope)
      .maybeSingle(),
  ]);

  if (!sigResult.data?.signature) return { hasSignature: false, matchPercent: null };
  if (!dnaResult.data?.axes) return { hasSignature: true, matchPercent: null };

  const sig = sigResult.data.signature as Record<string, number>;
  const axes = dnaResult.data.axes as Record<string, number>;
  const sim = cosineSimilarity(sig, axes);
  const matchPercent = Math.round(((sim + 1) / 2) * 1000) / 10; // [-1,1] → [0,100]

  return { hasSignature: true, matchPercent };
}
