/**
 * Profile aggregate compute logic — shared between the API endpoint and
 * the nightly Inngest cron job.
 *
 * Wave 9: Tastes profile aggregation (DNA, persons, letterboxd stats, cross-domain).
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { userCentroidUniversalCached } from "@/lib/cache/centroidCache";
import {
  getUserTopPersons,
  type AffinityScope,
  type PersonAffinity,
} from "@/lib/recommender/personSignature";
import { findCrossDomainNeighbors } from "@/lib/recommender/crossDomain";
import { getTmdbPersonDetail } from "@/lib/external/tmdb";
import { computeLetterboxdStats } from "@/lib/profile/letterboxdStats";
import { withTimeout } from "@/lib/util/withTimeout";
import type { UniversalDna } from "@/lib/recommender/universalDna";
import type { LetterboxdStats } from "@/lib/profile/letterboxdStats";

export type ProfileScope = "movies" | "series" | "music" | "cross-domain";

export interface RadarAxes {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
  dialogueDensity: number;
  narrativeLinearity: number;
  emotionalIntensity: number;
  realismLevel: number;
}

export interface PersonEntry {
  extId: string;
  name: string;
  avatar?: string | null;
  affinityScore: number;
  workCount: number;
  /**
   * Cross-domain örtüşme durumu (sadece scope="cross-domain" aggregate'inde dolar).
   *   - "movies": yalnız filmlerde
   *   - "series": yalnız dizilerde
   *   - "both"  : hem film hem dizide — overlap rozeti
   */
  overlap?: "movies" | "series" | "both";
}

export interface CrossDomainBridgeEntry {
  sourceScope: string;
  targetScope: string;
  similarity: number;
  exampleItems: unknown[];
}

export interface DominantTags {
  atmosphere: string[];
  themes: string[];
  cinematography: string[];
}

export interface ProfileAggregateResult {
  aggregateDna: UniversalDna | null;
  radarAxes: RadarAxes | null;
  topDirectors: PersonEntry[];
  topActors: PersonEntry[];
  letterboxdStats: LetterboxdStats | null;
  crossDomainBridges: CrossDomainBridgeEntry[] | null;
  dominantTags: DominantTags;
  tasteStatement: string | null;
  partial: boolean;
  failures: string[];
}

// ── Helper: UniversalDna → RadarAxes (fallback) ──────────────────────────────
// Bu mapping LOSSY: UniversalDna 5 boyuta sıkıştırılmış, orijinal 8 eksene
// (visuality/dialogueDensity/narrativeLinearity ayrı) tam dönüş yok. Sadece
// movies/series rows yokken (ör. music-only) fallback olarak kullanılır.
// movies/series için aşağıdaki computeMovieDnaRadarAxes tercih edilir.

function dnaToRadarAxes(dna: UniversalDna | null): RadarAxes | null {
  if (!dna) return null;
  return {
    pacing: dna.pacing ?? 5,
    mood: dna.mood ?? 5,
    complexity: dna.complexity ?? 5,
    visuality: 10 - (dna.narrativeDensity ?? 5),
    dialogueDensity: dna.narrativeDensity ?? 5,
    narrativeLinearity: 10 - (dna.narrativeDensity ?? 5),
    emotionalIntensity: dna.intensity ?? 5,
    realismLevel: dna.realism ?? 5,
  };
}

// ── Helper: orijinal MovieDNA/SeriesDNA centroid'i (8 eksen) ─────────────────
// Profilde radar grafik 8 boyut gösteriyor. UniversalDna lossy olduğu için
// visuality ve narrativeLinearity aynı değeri veriyordu. Bu helper DB'deki
// orijinal JSON dna kolonundan 8 ekseni doğrudan ortalar.

interface RawDnaRow {
  rating: number;
  dna: {
    pacing?: number;
    mood?: number;
    complexity?: number;
    visuality?: number;
    dialogueDensity?: number;
    narrativeLinearity?: number;
    emotionalIntensity?: number;
    realismLevel?: number;
  } | null;
}

async function computeMovieDnaRadarAxes(
  userId: string,
  scope: ProfileScope,
): Promise<RadarAxes | null> {
  if (scope !== "movies" && scope !== "series" && scope !== "cross-domain") return null;
  const sb = getSupabaseAdmin();
  if (!sb) return null;

  const tables: Array<"movies" | "series"> =
    scope === "cross-domain" ? ["movies", "series"] : [scope];

  const allRows: RawDnaRow[] = [];
  for (const t of tables) {
    const { data } = await sb
      .from(t)
      .select("rating, dna")
      .eq("user_id", userId)
      .gte("rating", 6)
      .not("dna", "is", null)
      .limit(500);
    if (Array.isArray(data)) {
      allRows.push(...(data as RawDnaRow[]));
    }
  }
  if (allRows.length === 0) return null;

  // Rating-ağırlıklı ortalama. 6+ minimum, 10 max ağırlık.
  const weight = (r: number) => Math.max(0, Math.min(10, r));
  const axes: Array<keyof NonNullable<RawDnaRow["dna"]>> = [
    "pacing",
    "mood",
    "complexity",
    "visuality",
    "dialogueDensity",
    "narrativeLinearity",
    "emotionalIntensity",
    "realismLevel",
  ];

  const sums: Record<string, number> = {};
  const totalW: Record<string, number> = {};
  for (const ax of axes) {
    sums[ax] = 0;
    totalW[ax] = 0;
  }
  for (const row of allRows) {
    if (!row.dna) continue;
    const w = weight(row.rating);
    for (const ax of axes) {
      const v = row.dna[ax];
      if (typeof v === "number" && !isNaN(v)) {
        sums[ax] += v * w;
        totalW[ax] += w;
      }
    }
  }

  const get = (ax: keyof RadarAxes): number => {
    if (totalW[ax] === 0) return 5;
    return +(sums[ax] / totalW[ax]).toFixed(2);
  };

  return {
    pacing: get("pacing"),
    mood: get("mood"),
    complexity: get("complexity"),
    visuality: get("visuality"),
    dialogueDensity: get("dialogueDensity"),
    narrativeLinearity: get("narrativeLinearity"),
    emotionalIntensity: get("emotionalIntensity"),
    realismLevel: get("realismLevel"),
  };
}

// ── Helper: tags from UniversalDna ───────────────────────────────────────────

function extractDominantTags(dna: UniversalDna | null): DominantTags {
  if (!dna || !dna.tags?.length) {
    return { atmosphere: [], themes: [], cinematography: [] };
  }
  // Split tags into categories based on well-known keywords
  // Since UniversalDna.tags merges all tag types, we heuristically split them.
  // If original MovieDNA tags are preserved in order: atmosphere, themes, cinematography
  const tags = dna.tags;
  const third = Math.ceil(tags.length / 3);
  return {
    atmosphere: tags.slice(0, third),
    themes: tags.slice(third, third * 2),
    cinematography: tags.slice(third * 2),
  };
}

// ── Helper: PersonAffinity → PersonEntry with name + avatar ─────────────────
// 2026-05: name resolution fix. user_person_affinity'de name yok, person_signatures'tan
// veya TMDB person endpoint'inden çekilir. Eksikse "#extId" gösterilir.

async function enrichPersonsWithNameAndAvatar(
  persons: {
    extId: string;
    affinityScore: number;
    interactionCount: number;
    overlap?: "movies" | "series" | "both";
  }[],
  personType: "director" | "actor",
): Promise<PersonEntry[]> {
  if (persons.length === 0) return [];

  const extIds = persons.map((p) => p.extId);

  // 1. Bulk fetch names from person_signatures (cache-friendly: tek SQL sorgusu)
  const nameMap = new Map<string, string>();
  const sb = getSupabaseAdmin();
  if (sb) {
    try {
      const { data } = await sb
        .from("person_signatures")
        .select("ext_id, name")
        .eq("person_type", personType)
        .in("ext_id", extIds);
      if (Array.isArray(data)) {
        for (const row of data as Array<{ ext_id: string; name: string | null }>) {
          if (row.name && row.name.trim()) {
            nameMap.set(row.ext_id, row.name);
          }
        }
      }
    } catch {
      // sessizce TMDB fallback'e geç
    }
  }

  // 2. Her person için name + avatar (paralel TMDB çağrıları cache-friendly)
  const results: PersonEntry[] = await Promise.all(
    persons.map(async (p) => {
      let name: string | null = nameMap.get(p.extId) ?? null;
      let avatar: string | null = null;

      try {
        const numId = parseInt(p.extId, 10);
        if (!isNaN(numId)) {
          // Avatar her zaman lazım. Eğer name de eksikse aynı çağrıdan al.
          const detail = await withTimeout(
            getTmdbPersonDetail(numId),
            3000,
            { name: null, avatar: null },
          );
          avatar = detail.avatar;
          if (!name && detail.name) {
            name = detail.name;
          }
        }
      } catch {
        // ignore
      }

      return {
        extId: p.extId,
        name: name ?? `#${p.extId}`, // last-resort: ID with prefix (kullanıcı bunu görmemeli)
        avatar,
        affinityScore: p.affinityScore,
        workCount: p.interactionCount,
        overlap: p.overlap,
      };
    }),
  );

  return results;
}

// ── Helper: cross-domain bridges ─────────────────────────────────────────────

async function computeCrossDomainBridges(
  userId: string,
): Promise<CrossDomainBridgeEntry[]> {
  const scopes: Array<"movie" | "series" | "music"> = ["movie", "series", "music"];
  const bridges: CrossDomainBridgeEntry[] = [];

  // Get centroid for each scope
  const centroidMap = new Map<string, UniversalDna | null>();
  for (const s of scopes) {
    const profileScope = (s === "movie" ? "movies" : s) as ProfileScope;
    centroidMap.set(s, await userCentroidUniversalCached(userId, profileScope));
  }

  // Pairwise cross-domain similarity
  for (let i = 0; i < scopes.length; i++) {
    for (let j = i + 1; j < scopes.length; j++) {
      const srcScope = scopes[i];
      const tgtScope = scopes[j];
      const srcDna = centroidMap.get(srcScope);
      if (!srcDna) continue;

      const neighbors = await withTimeout(
        findCrossDomainNeighbors(srcDna, tgtScope, 3, userId),
        5000,
        []
      );

      if (neighbors.length > 0) {
        const avgSim =
          neighbors.reduce((s, n) => s + n.similarity, 0) / neighbors.length;
        bridges.push({
          sourceScope: srcScope === "movie" ? "movies" : srcScope,
          targetScope: tgtScope === "movie" ? "movies" : tgtScope,
          similarity: avgSim,
          exampleItems: neighbors.slice(0, 3).map((n) => ({
            extId: n.extId,
            scope: n.scope,
          })),
        });
      }
    }
  }

  return bridges;
}

// ── Main compute function ─────────────────────────────────────────────────────

/**
 * 2026-05-21: `getUserTopPersons` artık scope kabul ediyor.
 *   - ProfileScope "movies" → AffinityScope "movies"
 *   - ProfileScope "series" → AffinityScope "series"
 *   - ProfileScope "music"  → AffinityScope "music"
 *   - ProfileScope "cross-domain" → undefined (tüm scope'lar birleştirilir +
 *     overlap rozeti hesaplanır; aşağıda mergePersonsCrossDomain ile)
 */
function affinityScopeFor(scope: ProfileScope): AffinityScope | undefined {
  if (scope === "movies") return "movies";
  if (scope === "series") return "series";
  if (scope === "music") return "music";
  return undefined; // cross-domain → tüm scope'lar
}

/**
 * Movie + series scope'undaki affinity satırlarını birleştirir.
 * Hem filmlerde hem dizilerde geçen kişiler için affinity skorları toplanır,
 * `overlap` "both" damgası vurulur. Sadece bir scope'ta geçenler "movies" veya
 * "series" damgası alır. Cross-domain tab'i bu çıktıyı kullanır.
 */
async function mergePersonsCrossDomain(
  userId: string,
  personType: "director" | "actor",
  limit: number,
): Promise<PersonAffinity[]> {
  const [movies, series] = await Promise.all([
    getUserTopPersons(userId, personType, 50, "movies"),
    getUserTopPersons(userId, personType, 50, "series"),
  ]);
  const byId = new Map<string, PersonAffinity & { overlap: "movies" | "series" | "both" }>();
  for (const p of movies) {
    byId.set(p.extId, { ...p, overlap: "movies" });
  }
  for (const p of series) {
    const existing = byId.get(p.extId);
    if (existing) {
      existing.affinityScore += p.affinityScore;
      existing.interactionCount += p.interactionCount;
      existing.overlap = "both";
    } else {
      byId.set(p.extId, { ...p, overlap: "series" });
    }
  }
  // Önce "both" olanları (örtüşme), sonra affinity'ye göre
  return Array.from(byId.values())
    .sort((a, b) => {
      if (a.overlap === "both" && b.overlap !== "both") return -1;
      if (b.overlap === "both" && a.overlap !== "both") return 1;
      return b.affinityScore - a.affinityScore;
    })
    .slice(0, limit);
}

export async function computeAggregate(
  userId: string,
  scope: ProfileScope
): Promise<ProfileAggregateResult> {
  const failures: string[] = [];
  let partial = false;

  const affinityScope = affinityScopeFor(scope);

  // 1. Parallel jobs with timeout
  const [dnaResult, directorsResult, actorsResult, letterboxdResult, crossDomainResult] =
    await Promise.allSettled([
      withTimeout(userCentroidUniversalCached(userId, scope), 8000, null),
      withTimeout(
        scope === "cross-domain"
          ? mergePersonsCrossDomain(userId, "director", 8)
          : getUserTopPersons(userId, "director", 8, affinityScope),
        8000,
        [],
      ),
      withTimeout(
        scope === "cross-domain"
          ? mergePersonsCrossDomain(userId, "actor", 8)
          : getUserTopPersons(userId, "actor", 8, affinityScope),
        8000,
        [],
      ),
      withTimeout(
        scope === "movies" || scope === "cross-domain"
          ? computeLetterboxdStats(userId)
          : Promise.resolve(null),
        8000,
        null
      ),
      withTimeout(
        scope === "cross-domain"
          ? computeCrossDomainBridges(userId)
          : Promise.resolve(null),
        20000,
        null
      ),
    ]);

  // 2. Unwrap settled results
  const aggregateDna =
    dnaResult.status === "fulfilled" ? dnaResult.value : null;
  if (dnaResult.status === "rejected") {
    failures.push("aggregateDna failed");
    partial = true;
  }

  const rawDirectors =
    directorsResult.status === "fulfilled" ? directorsResult.value : [];
  if (directorsResult.status === "rejected") {
    failures.push("topDirectors failed");
    partial = true;
  }

  const rawActors =
    actorsResult.status === "fulfilled" ? actorsResult.value : [];
  if (actorsResult.status === "rejected") {
    failures.push("topActors failed");
    partial = true;
  }

  const letterboxdStats =
    letterboxdResult.status === "fulfilled" ? letterboxdResult.value : null;
  if (letterboxdResult.status === "rejected") {
    failures.push("letterboxdStats failed");
    partial = true;
  }

  const crossDomainBridges =
    crossDomainResult.status === "fulfilled" ? crossDomainResult.value : null;
  if (crossDomainResult.status === "rejected") {
    failures.push("crossDomainBridges failed");
    partial = true;
  }

  // 3. Enrich persons with name + avatar (person_signatures JOIN + TMDB fallback)
  const [topDirectors, topActors] = await Promise.all([
    enrichPersonsWithNameAndAvatar(rawDirectors, "director"),
    enrichPersonsWithNameAndAvatar(rawActors, "actor"),
  ]);

  // 4. Derive radar axes and dominant tags from DNA
  //    Movies/series/cross-domain için 8-eksen orijinal centroid'i tercih et;
  //    music-only veya boşsa UniversalDna fallback kullan.
  let radarAxes: RadarAxes | null = null;
  if (scope === "movies" || scope === "series" || scope === "cross-domain") {
    radarAxes = await withTimeout(computeMovieDnaRadarAxes(userId, scope), 4000, null);
  }
  if (!radarAxes) {
    radarAxes = dnaToRadarAxes(aggregateDna);
  }
  const dominantTags = extractDominantTags(aggregateDna);

  // 5. Taste statement — simple template (Gemini integration in future wave)
  let tasteStatement: string | null = null;
  if (dominantTags.themes.length > 0 || dominantTags.atmosphere.length > 0) {
    const theme = dominantTags.themes[0] ?? dominantTags.atmosphere[0] ?? "";
    const atm = dominantTags.atmosphere[0] ?? dominantTags.themes[0] ?? "";
    tasteStatement = `Sen ${theme} ve ${atm} ağırlıklı içerik seven biri.`;
  }

  return {
    aggregateDna,
    radarAxes,
    topDirectors,
    topActors,
    letterboxdStats,
    crossDomainBridges,
    dominantTags,
    tasteStatement,
    partial,
    failures,
  };
}

// ── Supabase cache UPSERT ─────────────────────────────────────────────────────

export async function upsertProfileCache(
  userId: string,
  scope: ProfileScope,
  result: ProfileAggregateResult
): Promise<void> {
  const client = getSupabaseAdmin();
  if (!client) return;

  const payload = {
    user_id: userId,
    scope,
    computed_at: new Date().toISOString(),
    aggregate_dna: result.aggregateDna ?? null,
    radar_axes: result.radarAxes ?? null,
    top_directors: result.topDirectors,
    top_actors: result.topActors,
    letterboxd_stats: result.letterboxdStats ?? null,
    cross_domain_bridges: result.crossDomainBridges ?? null,
    dominant_tags: result.dominantTags,
    taste_statement: result.tasteStatement ?? null,
    partial: result.partial,
    failures: result.failures,
  };

  const { error } = await client.from("user_profile_cache").upsert(payload, {
    onConflict: "user_id,scope",
  });

  if (error) {
    console.warn("[upsertProfileCache] upsert failed", error);
  }
}

// ── Cache row mapper ──────────────────────────────────────────────────────────

export function mapCacheRow(row: Record<string, unknown>): Omit<ProfileAggregateResult, "partial" | "failures"> {
  return {
    aggregateDna: (row.aggregate_dna as UniversalDna | null) ?? null,
    radarAxes: (row.radar_axes as RadarAxes | null) ?? null,
    topDirectors: (row.top_directors as PersonEntry[]) ?? [],
    topActors: (row.top_actors as PersonEntry[]) ?? [],
    letterboxdStats: (row.letterboxd_stats as LetterboxdStats | null) ?? null,
    crossDomainBridges: (row.cross_domain_bridges as CrossDomainBridgeEntry[] | null) ?? null,
    dominantTags: (row.dominant_tags as DominantTags) ?? {
      atmosphere: [],
      themes: [],
      cinematography: [],
    },
    tasteStatement: (row.taste_statement as string | null) ?? null,
  };
}
