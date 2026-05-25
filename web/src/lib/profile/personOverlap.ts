import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// ── Shared server client (read-only, no cookie writes needed) ─────────────────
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
  watchedMovies: Array<{ tmdbId: number; userRating: number | null }>;
  watchedSeries: Array<{ tmdbId: number; userRating: number | null }>;
  watchedCount: number;
  avgUserRating: number | null;
  topRatedWork: { tmdbId: number; scope: "movies" | "series"; rating: number } | null;
}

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

  const movies = movieTmdbIds.slice(0, 200);
  const series = seriesTmdbIds.slice(0, 200);
  if (movies.length === 0 && series.length === 0) return empty;

  const supabase = await makeSupabase();

  // Single query: OR across both scopes, only include present IDs
  let query = supabase
    .from("user_library")
    .select("tmdb_id, scope, user_rating")
    .eq("user_id", userId);

  if (movies.length > 0 && series.length > 0) {
    query = query.or(
      `and(scope.eq.movies,tmdb_id.in.(${movies.join(",")})),and(scope.eq.series,tmdb_id.in.(${series.join(",")}))`
    );
  } else if (movies.length > 0) {
    query = query.eq("scope", "movies").in("tmdb_id", movies);
  } else {
    query = query.eq("scope", "series").in("tmdb_id", series);
  }

  const { data, error } = await query;
  if (error || !data) return empty;

  const watchedMovies = data
    .filter((r) => r.scope === "movies")
    .map((r) => ({ tmdbId: r.tmdb_id as number, userRating: r.user_rating as number | null }));
  const watchedSeries = data
    .filter((r) => r.scope === "series")
    .map((r) => ({ tmdbId: r.tmdb_id as number, userRating: r.user_rating as number | null }));

  const ratings = data
    .map((r) => r.user_rating as number | null)
    .filter((v): v is number => v !== null);

  const avgUserRating =
    ratings.length > 0
      ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
      : null;

  const topRatedWork = data.reduce<PersonOverlap["topRatedWork"]>((best, r) => {
    const rating = r.user_rating as number | null;
    if (rating === null) return best;
    if (best === null || rating > best.rating) {
      return { tmdbId: r.tmdb_id as number, scope: r.scope as "movies" | "series", rating };
    }
    return best;
  }, null);

  return {
    watchedMovies,
    watchedSeries,
    watchedCount: data.length,
    avgUserRating,
    topRatedWork,
  };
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
  const matchPercent = Math.round(((sim + 1) / 2) * 1000) / 10; // [-1,1] → [0,100], 1 decimal

  return { hasSignature: true, matchPercent };
}
