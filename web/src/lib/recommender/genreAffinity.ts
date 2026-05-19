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
      const rawGenres = row.genres as unknown[] | null;
      if (!Array.isArray(rawGenres)) continue;

      const genres = rawGenres
        .map((g) => normalizeGenreToId(g))
        .filter((gid): gid is number => gid !== null);

      const createdAt = row.created_at as string | null;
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

const NAME_TO_GENRE_ID: Record<string, number> = {};
for (const [id, name] of Object.entries(TMDB_GENRE_NAMES)) {
  NAME_TO_GENRE_ID[name.toLowerCase()] = Number(id);
}
NAME_TO_GENRE_ID["sci-fi"] = 878;
NAME_TO_GENRE_ID["science fiction"] = 878;
NAME_TO_GENRE_ID["action & adventure"] = 10759;
NAME_TO_GENRE_ID["sci-fi & fantasy"] = 10765;
NAME_TO_GENRE_ID["war & politics"] = 10768;

// Turkish translations mapping support
NAME_TO_GENRE_ID["dram"] = 18;
NAME_TO_GENRE_ID["gerilim"] = 53;
NAME_TO_GENRE_ID["aksiyon"] = 28;
NAME_TO_GENRE_ID["komedi"] = 35;
NAME_TO_GENRE_ID["aşk"] = 10749;
NAME_TO_GENRE_ID["romantik"] = 10749;
NAME_TO_GENRE_ID["korku"] = 27;
NAME_TO_GENRE_ID["macera"] = 12;
NAME_TO_GENRE_ID["belgesel"] = 99;
NAME_TO_GENRE_ID["bilim kurgu"] = 878;
NAME_TO_GENRE_ID["bilim-kurgu"] = 878;
NAME_TO_GENRE_ID["aile"] = 10751;
NAME_TO_GENRE_ID["fantastik"] = 14;
NAME_TO_GENRE_ID["gizem"] = 9648;
NAME_TO_GENRE_ID["tarih"] = 36;
NAME_TO_GENRE_ID["müzik"] = 10402;
NAME_TO_GENRE_ID["savaş"] = 10752;
NAME_TO_GENRE_ID["kovboy"] = 37;
NAME_TO_GENRE_ID["vahşi batı"] = 37;

/**
 * Safely normalizes any genre representation (TMDB ID number, string number, or name)
 * to its standard TMDB numeric ID.
 */
export function normalizeGenreToId(g: unknown): number | null {
  if (typeof g === "number") return g;
  if (typeof g === "string") {
    const parsed = parseInt(g, 10);
    if (!isNaN(parsed)) return parsed;
    const normalized = g.trim().toLowerCase();
    const mapped = NAME_TO_GENRE_ID[normalized];
    if (mapped !== undefined) return mapped;
  }
  return null;
}
