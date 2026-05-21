/**
 * TASK 1 — UserTasteProfile Aggregator (Foundation).
 *
 * Discover endpoint'inin başında tek bir çağrı ile tüm kullanıcı sinyallerini
 * tek nesneye toplar. Her alt sistem bu nesneyi parametre alır.
 * 5dk LRU cache ile tekrarlı çağrılarda DB yükü minimalize edilir.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getUserTopPersons } from "@/lib/recommender/personSignature";
import { normalizeGenreToId } from "./genreAffinity";
import { buildNegativeProfile, emptyNegativeProfile } from "@/lib/recommender/negativeProfile";
import { getTmdbPersonDetail } from "@/lib/external/tmdb";
import { computeGenreAffinity } from "@/lib/recommender/genreAffinity";
import { userCentroidUniversalCached } from "@/lib/cache/centroidCache";
import { withTimeout } from "@/lib/util/withTimeout";
import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";
import type { NegativeProfile } from "@/lib/recommender/negativeProfile";
import type { GenreAffinityResult } from "@/lib/recommender/genreAffinity";
import type { UniversalDna } from "@/lib/recommender/universalDna";

// ── Types ─────────────────────────────────────────────────────────────────────

export type TasteScope = "movie" | "series";

export interface RatingEntry {
  extId: string;
  rating: number;
  ratedAt: string | null;
  title: string;
  genres: number[];
}

export interface PersonAffinity {
  extId: string;
  name: string;
  affinityScore: number;
  interactionCount: number;
}

export interface UserTasteProfile {
  userId: string;
  scope: TasteScope;
  /** Aggregated user DNA (from user_profile_cache) */
  dna: MovieDNA | SeriesDNA | null;
  /** Universal DNA centroid */
  centroid: UniversalDna | null;
  /** All rated items (rating ≥ 1) */
  ratings: RatingEntry[];
  /** Top rated items (rating ≥ 8, max 20) — for Gemini prompt */
  topRated: RatingEntry[];
  /** Low rated items (rating ≤ 4, max 10) — for negative signal */
  lowRated: RatingEntry[];
  /** Top directors by affinity */
  topDirectors: PersonAffinity[];
  /** Top actors by affinity */
  topActors: PersonAffinity[];
  /** Genre affinity map */
  genreAffinity: GenreAffinityResult;
  /** Negative profile (disliked genres/directors/actors/decades) */
  negativeProfile: NegativeProfile;
  /** Decade distribution (decade string → count) */
  decadeDist: Record<string, number>;
  /** Custom lists (list name → tmdb_id strings) */
  customListNames: string[];
  /** User tag frequency (tag → count) */
  userTagFrequency: Map<string, number>;
  /** 2026-05: item_themes tablosundan derive edilen kanonik tag frekans haritası */
  userCanonicalTagFrequency: Map<string, number>;
  /** Recently shown recommendation ext_ids (for dedup) */
  recentlyShown: Set<string>;
  /** Total rated count — used for cold start detection */
  totalRated: number;
  /** Timestamp when profile was built */
  builtAt: number;
}

// ── LRU Cache ─────────────────────────────────────────────────────────────────

const CACHE_TTL = 5 * 60_000; // 5 minutes
const _profileCache = new Map<string, { profile: UserTasteProfile; at: number }>();

function cacheKey(userId: string, scope: TasteScope): string {
  return `${userId}:${scope}`;
}

/** Invalidate cache for a user (call after rating change) */
export function invalidateTasteProfileCache(userId: string): void {
  for (const key of _profileCache.keys()) {
    if (key.startsWith(userId + ":")) {
      _profileCache.delete(key);
    }
  }
}

async function enrichPersonNames(
  persons: { extId: string; affinityScore: number; interactionCount: number }[],
  sb: any
): Promise<PersonAffinity[]> {
  if (persons.length === 0) return [];

  const extIds = persons.map((p) => p.extId);
  const nameMap = new Map<string, string>();

  // 1. Fetch from person_signatures
  if (sb) {
    try {
      const { data } = await sb
        .from("person_signatures")
        .select("ext_id, name")
        .in("ext_id", extIds);
      if (data) {
        for (const row of data) {
          if (row.name) {
            nameMap.set(String(row.ext_id), row.name);
          }
        }
      }
    } catch (err) {
      console.warn("[enrichPersonNames] Failed to query person_signatures:", err);
    }
  }

  // 2. Fetch from TMDB for missing names
  const missingExtIds = extIds.filter((id) => !nameMap.has(id));
  if (missingExtIds.length > 0) {
    try {
      const details = await Promise.all(
        missingExtIds.map(async (id) => {
          try {
            const detail = await getTmdbPersonDetail(id);
            return { id, name: detail.name };
          } catch {
            return { id, name: null };
          }
        })
      );
      for (const d of details) {
        if (d.name) {
          nameMap.set(d.id, d.name);
        }
      }
    } catch (err) {
      console.warn("[enrichPersonNames] Failed to fetch names from TMDB:", err);
    }
  }

  return persons.map((p) => ({
    extId: p.extId,
    name: nameMap.get(p.extId) || `Person #${p.extId}`,
    affinityScore: p.affinityScore,
    interactionCount: p.interactionCount,
  }));
}

// ── Main Builder ──────────────────────────────────────────────────────────────

export async function buildUserTasteProfile(
  userId: string,
  scope: TasteScope
): Promise<UserTasteProfile> {
  // Cache check
  const key = cacheKey(userId, scope);
  const cached = _profileCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL) {
    return cached.profile;
  }

  const sb = getSupabaseAdmin();
  const tableName = scope === "movie" ? "movies" : "series";
  const profileScope = scope === "movie" ? "movies" : "series";

  // ── Parallel DB queries ──
  const [
    ratingsResult,
    directorsResult,
    actorsResult,
    centroidResult,
    negativeResult,
    genreResult,
    recentlyShownResult,
    profileCacheResult,
  ] = await Promise.allSettled([
    // 1. All ratings
    sb
      ? sb.from(tableName)
          .select("tmdb_id, title, rating, created_at, genres, dna, user_meta")
          .eq("user_id", userId)
          .not("rating", "is", null)
          .order("rating", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: null, error: null }),

    // 2. Top directors (20)
    withTimeout(getUserTopPersons(userId, "director", 20), 6000, []),

    // 3. Top actors (20)
    withTimeout(getUserTopPersons(userId, "actor", 20), 6000, []),

    // 4. Universal DNA centroid
    withTimeout(userCentroidUniversalCached(userId, profileScope), 6000, null),

    // 5. Negative profile
    withTimeout(buildNegativeProfile(userId, profileScope), 6000, emptyNegativeProfile()),

    // 6. Genre affinity
    withTimeout(computeGenreAffinity(userId, profileScope), 6000, { affinityMap: new Map(), topGenres: [], itemCount: 0 }),

    // 7. Recently shown (last 60 days)
    sb
      ? sb.from("shown_recommendations")
          .select("ext_id")
          .eq("user_id", userId)
          .eq("scope", profileScope)
          .gte("shown_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
          .limit(200)
      : Promise.resolve({ data: null, error: null }),

    // 8. Profile cache (aggregate DNA)
    sb
      ? sb.from("user_profile_cache")
          .select("aggregate_dna")
          .eq("user_id", userId)
          .eq("scope", profileScope)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  // ── Unwrap results ──
  const ratingsData = ratingsResult.status === "fulfilled"
    ? ((ratingsResult.value as { data: unknown[] | null }).data ?? [])
    : [];

  const rawDirectors = directorsResult.status === "fulfilled"
    ? (directorsResult.value as { extId: string; affinityScore: number; interactionCount: number }[])
    : [];

  const rawActors = actorsResult.status === "fulfilled"
    ? (actorsResult.value as { extId: string; affinityScore: number; interactionCount: number }[])
    : [];

  const [directors, actors] = await Promise.all([
    enrichPersonNames(rawDirectors, sb),
    enrichPersonNames(rawActors, sb),
  ]);

  const centroid = centroidResult.status === "fulfilled"
    ? (centroidResult.value as UniversalDna | null)
    : null;

  const negativeProfile = negativeResult.status === "fulfilled"
    ? (negativeResult.value as NegativeProfile)
    : emptyNegativeProfile();

  const genreAffinity = genreResult.status === "fulfilled"
    ? (genreResult.value as GenreAffinityResult)
    : { affinityMap: new Map<number, number>(), topGenres: [] as number[], itemCount: 0 };

  const recentlyShownData = recentlyShownResult.status === "fulfilled"
    ? ((recentlyShownResult.value as { data: unknown[] | null }).data ?? [])
    : [];

  const profileCacheData = profileCacheResult.status === "fulfilled"
    ? (profileCacheResult.value as { data: { aggregate_dna: unknown } | null }).data
    : null;

  // ── Transform ratings ──
  const ratings: RatingEntry[] = (ratingsData as Record<string, unknown>[]).map(row => ({
    extId: String(row.tmdb_id),
    rating: row.rating as number,
    ratedAt: (row.created_at as string) ?? null,
    title: (row.title as string) ?? "",
    genres: Array.isArray(row.genres)
      ? (row.genres as unknown[])
          .map((g) => normalizeGenreToId(g))
          .filter((gid): gid is number => gid !== null)
      : [],
  }));

  const topRated = ratings.filter(r => r.rating >= 8).slice(0, 20);
  const lowRated = ratings.filter(r => r.rating <= 4).slice(0, 10);

  // ── Decade distribution ──
  const decadeDist: Record<string, number> = {};
  for (const r of ratings) {
    // Extract from rated items (year not in select, derive from ratedAt or use title year)
    // For now, we'll build this from the full ratings query which doesn't have year
    // This will be populated from the ratings data if year is available
  }

  // ── Custom list names ──
  const customListSet = new Set<string>();
  for (const row of ratingsData as Record<string, unknown>[]) {
    const meta = row.user_meta as { customLists?: string[] } | null;
    if (meta?.customLists) {
      for (const list of meta.customLists) {
        customListSet.add(list);
      }
    }
  }

  // ── User tag frequency ──
  const userTagFrequency = new Map<string, number>();
  for (const row of ratingsData as Record<string, unknown>[]) {
    const meta = row.user_meta as { userTags?: string[] } | null;
    if (meta?.userTags) {
      for (const tag of meta.userTags) {
        userTagFrequency.set(tag, (userTagFrequency.get(tag) ?? 0) + 1);
      }
    }
  }

  // ── 2026-05: Canonical tag frequency (item_themes tablosundan) ──
  // Kullanıcının rating >= 6 verdiği tüm item'ların kanonik tag'lerini çek,
  // rating >= 8 ise 2x ağırlık, rating >= 6 ise 1x ağırlık.
  const userCanonicalTagFrequency = new Map<string, number>();
  if (sb && ratings.length > 0) {
    try {
      const ratedExtIds = ratings.filter(r => r.rating >= 6).map(r => r.extId);
      const ratingMap = new Map(ratings.map(r => [r.extId, r.rating]));
      if (ratedExtIds.length > 0) {
        const { data: tagRows } = await sb
          .from("item_themes")
          .select("ext_id, canonical_tag, weight")
          .eq("scope", scope)
          .in("ext_id", ratedExtIds);
        if (tagRows && tagRows.length > 0) {
          for (const row of tagRows) {
            const r = ratingMap.get(String(row.ext_id)) ?? 6;
            const ratingWeight = r >= 8 ? 2 : 1; // yüksek puanlı filmler 2x ağırlık
            const tagWeight = (row.weight as number) ?? 1;
            const contribution = ratingWeight * tagWeight;
            userCanonicalTagFrequency.set(
              row.canonical_tag as string,
              (userCanonicalTagFrequency.get(row.canonical_tag as string) ?? 0) + contribution
            );
          }
        }
      }
    } catch (err) {
      console.warn("[userTasteProfile] canonical tag frequency error:", err instanceof Error ? err.message : err);
    }
  }

  // ── Recently shown set ──
  const recentlyShown = new Set<string>();
  for (const row of recentlyShownData as Record<string, unknown>[]) {
    if (row.ext_id) recentlyShown.add(String(row.ext_id));
  }

  // ── Aggregate DNA ──
  const dna = profileCacheData?.aggregate_dna as MovieDNA | SeriesDNA | null ?? null;

  // ── Build profile ──
  const profile: UserTasteProfile = {
    userId,
    scope,
    dna,
    centroid,
    ratings,
    topRated,
    lowRated,
    topDirectors: directors,
    topActors: actors,
    genreAffinity,
    negativeProfile,
    decadeDist,
    customListNames: [...customListSet],
    userTagFrequency,
    userCanonicalTagFrequency,
    recentlyShown,
    totalRated: ratings.length,
    builtAt: Date.now(),
  };

  // Cache the profile
  _profileCache.set(key, { profile, at: Date.now() });

  return profile;
}
