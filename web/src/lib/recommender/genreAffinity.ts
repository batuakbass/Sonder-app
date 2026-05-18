/**
 * TASK 3 — Genre Affinity Map (positive side).
 * T0 (genre migration) ön koşul: movies/series tablolarında `genres JSONB` kolonu olmalı.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { temporalWeight } from "./temporalWeights";

export interface GenreAffinityResult {
  affinityMap: Map<number, number>;
  topGenres: number[];
  itemCount: number;
}

export async function computeGenreAffinity(
  userId: string,
  scope: "movies" | "series"
): Promise<GenreAffinityResult> {
  const sb = getSupabaseAdmin();
  if (!sb) return { affinityMap: new Map(), topGenres: [], itemCount: 0 };

  try {
    const { data, error } = await sb
      .from(scope)
      .select("rating, genres, created_at")
      .eq("user_id", userId)
      .gte("rating", 6)
      .not("rating", "is", null)
      .not("genres", "is", null)
      .limit(500);

    if (error || !data || data.length === 0) {
      return { affinityMap: new Map(), topGenres: [], itemCount: 0 };
    }

    const genreScores = new Map<number, { weightedSum: number; totalWeight: number; count: number }>();

    for (const row of data) {
      const rating = row.rating as number;
      const genres = row.genres as number[] | null;
      const createdAt = row.created_at as string | null;
      if (!Array.isArray(genres)) continue;

      const tw = temporalWeight(createdAt);
      for (const gid of genres) {
        const acc = genreScores.get(gid) ?? { weightedSum: 0, totalWeight: 0, count: 0 };
        acc.weightedSum += rating * tw;
        acc.totalWeight += tw;
        acc.count += 1;
        genreScores.set(gid, acc);
      }
    }

    const affinityMap = new Map<number, number>();
    for (const [gid, acc] of genreScores) {
      if (acc.count < 2) continue;
      const avgRating = acc.weightedSum / acc.totalWeight;
      const normalized = Math.min(1, Math.max(0, (avgRating - 5) / 5));
      affinityMap.set(gid, normalized);
    }

    const sorted = [...affinityMap.entries()].sort((a, b) => b[1] - a[1]);
    const topGenres = sorted.slice(0, 5).map(([gid]) => gid);

    return { affinityMap, topGenres, itemCount: data.length };
  } catch (err) {
    console.error("[genreAffinity] computeGenreAffinity error:", err);
    return { affinityMap: new Map(), topGenres: [], itemCount: 0 };
  }
}

/** TMDB genre ID → name (statik, değişmez) */
export const TMDB_GENRE_NAMES: Record<number, string> = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy",
  80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family",
  14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music",
  9648: "Mystery", 10749: "Romance", 878: "Science Fiction",
  10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western",
  10759: "Action & Adventure", 10762: "Kids", 10763: "News",
  10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap",
  10767: "Talk", 10768: "War & Politics",
};
