/**
 * Wave 18 — Aggregate TMDB keyword IDs from a user's high-rated library.
 *
 * Fetches tmdb_ids for movies/series rated ≥ 7, calls getMovieKeywords /
 * getSeriesKeywords (both cached at call site), then ranks IDs by frequency.
 * Graceful-only: returns [] on cold-start or any failure.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getMovieKeywords, getSeriesKeywords } from "@/lib/external/tmdb";

export async function getUserTopKeywords(
  userId: string,
  scope: "movies" | "series",
  limit: number = 30
): Promise<{ id: string; frequency: number }[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return [];

  const tableName = scope === "movies" ? "movies" : "series";

  let tmdbIds: number[];
  try {
    const { data } = await sb
      .from(tableName)
      .select("tmdb_id")
      .eq("user_id", userId)
      .gte("rating", 7)
      .limit(200);

    if (!data || data.length === 0) return [];
    tmdbIds = data
      .map((r: { tmdb_id: unknown }) =>
        typeof r.tmdb_id === "number" ? r.tmdb_id : null
      )
      .filter((id): id is number => id !== null);
  } catch {
    return [];
  }

  if (tmdbIds.length === 0) return [];

  const keywordFn = scope === "movies" ? getMovieKeywords : getSeriesKeywords;

  // Fetch keyword lists in parallel (all are cached at the TMDB layer)
  const keywordArrays = await Promise.allSettled(
    tmdbIds.map((id) => keywordFn(id).catch(() => []))
  );

  const freqMap = new Map<string, number>();
  for (const result of keywordArrays) {
    if (result.status !== "fulfilled") continue;
    for (const kw of result.value) {
      const key = String(kw.id);
      freqMap.set(key, (freqMap.get(key) ?? 0) + 1);
    }
  }

  if (freqMap.size === 0) return [];

  return Array.from(freqMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, frequency]) => ({ id, frequency }));
}
