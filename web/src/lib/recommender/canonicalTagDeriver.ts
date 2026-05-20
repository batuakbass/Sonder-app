/**
 * canonicalTagDeriver.ts
 *
 * Pure, side-effect-free function that derives canonical tags for a movie/series/book/music item
 * by combining three signal channels: AI DNA output, TMDB human-tagged keywords, and heuristics.
 * Output is intended to be upserted into the `item_themes` table.
 *
 * Called from: app/api/movies/analyze-dna/route.ts, app/api/series/analyze-dna/route.ts,
 *              inngest/functions/backfillCanonicalTags.ts, scripts/seedTopMovies.ts
 */

import type { TmdbKeyword } from "@/lib/external/tmdb";
import type { SymbolicHints } from "@/lib/recommender/symbolicFeatures";
import { mapToUniversalTag } from "@/lib/recommender/universalTags";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CanonicalTagSource = "ai_dna" | "tmdb_keyword" | "heuristic";

export interface DerivedCanonicalTag {
  /** Türkçe kanonik tag adı, universalTags.ts'in canonical alanı */
  tag: string;
  /** 0-3 arası birleştirilmiş ağırlık */
  weight: number;
  /** Asıl kaynak (öncelik sırasıyla: ai_dna > tmdb_keyword > heuristic) */
  source: CanonicalTagSource;
}

export interface DeriveCanonicalTagsInput {
  dna: {
    themes?: string[];
    atmosphere?: string[];
    cinematography?: string[];
    pacing?: number;
    mood?: number;
    complexity?: number;
    visuality?: number;
  };
  tmdbKeywords: TmdbKeyword[];
  symbolic: SymbolicHints;
  scope: "movie" | "series" | "book" | "music";
}

// ---------------------------------------------------------------------------
// Source priority helper
// ---------------------------------------------------------------------------

const SOURCE_PRIORITY: Record<CanonicalTagSource, number> = {
  ai_dna: 3,
  tmdb_keyword: 2,
  heuristic: 1,
};

function higherPrioritySource(
  a: CanonicalTagSource,
  b: CanonicalTagSource
): CanonicalTagSource {
  return SOURCE_PRIORITY[a] >= SOURCE_PRIORITY[b] ? a : b;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function deriveCanonicalTags(
  input: DeriveCanonicalTagsInput
): DerivedCanonicalTag[] {
  // Step 1: accumulator map  canonical → { weight, source }
  const acc = new Map<string, { weight: number; source: CanonicalTagSource }>();

  // Step 2: addTag helper
  function addTag(
    canonical: string,
    addWeight: number,
    candidateSource: CanonicalTagSource
  ): void {
    const existing = acc.get(canonical);
    if (existing) {
      acc.set(canonical, {
        weight: existing.weight + addWeight,
        source: higherPrioritySource(existing.source, candidateSource),
      });
    } else {
      acc.set(canonical, { weight: addWeight, source: candidateSource });
    }
  }

  // Step 3: Channel 1 — AI DNA (weight 1.0, source ai_dna)
  const dnaRaw = [
    ...(input.dna.themes ?? []),
    ...(input.dna.atmosphere ?? []),
    ...(input.dna.cinematography ?? []),
  ];
  for (const raw of dnaRaw) {
    const mapped = mapToUniversalTag(raw);
    if (mapped) addTag(mapped.canonical, 1.0, "ai_dna");
  }

  // Step 4: Channel 2 — TMDB keywords (weight 0.7, source tmdb_keyword)
  for (const kw of input.tmdbKeywords) {
    const mapped = mapToUniversalTag(kw.name);
    if (mapped) addTag(mapped.canonical, 0.7, "tmdb_keyword");
  }

  // Step 5: Channel 3 — Heuristics (weight 0.5, source heuristic)
  const dna = input.dna;
  const sym = input.symbolic;

  // isEpic → görsellik yoğunluğu + anlatısal derinlik
  if (sym.isEpic === true) {
    addTag("Görsellik Yoğunluğu", 0.5, "heuristic");
    addTag("Anlatısal Derinlik", 0.5, "heuristic");
  }

  // isCanon + high complexity → karmaşıklık
  if (sym.isCanon === true && (dna.complexity ?? 0) >= 7) {
    addTag("Karmaşıklık", 0.5, "heuristic");
  }

  // thriller + dark mood → psikolojik gerilim
  if (sym.genres.includes("thriller") && (dna.mood ?? 5) < 4) {
    addTag("Psikolojik Gerilim", 0.5, "heuristic");
  }

  // thriller + mid mood → gerilim
  if (
    sym.genres.includes("thriller") &&
    (dna.mood ?? 5) >= 4 &&
    (dna.mood ?? 5) < 6
  ) {
    addTag("Gerilim", 0.5, "heuristic");
  }

  // asian + slow pacing → slow burn + sessizlik
  if (sym.region === "asian" && (dna.pacing ?? 5) <= 4) {
    addTag("Slow Burn", 0.5, "heuristic");
    addTag("Sessizlik", 0.5, "heuristic");
  }

  // very slow pacing → sessizlik
  if ((dna.pacing ?? 5) <= 3) {
    addTag("Sessizlik", 0.5, "heuristic");
  }

  // sci-fi epic → uzay operası
  if (sym.genres.includes("science fiction") && sym.isEpic) {
    addTag("Uzay Operası", 0.5, "heuristic");
  }

  // high visuality → görsellik yoğunluğu
  if ((dna.visuality ?? 0) >= 8) {
    addTag("Görsellik Yoğunluğu", 0.5, "heuristic");
  }

  // crime + drama → yeraltı dünyası
  if (
    sym.genres.includes("crime") &&
    sym.genres.includes("drama")
  ) {
    addTag("Yeraltı Dünyası", 0.5, "heuristic");
  }

  // horror or thriller + very dark mood + high complexity → ahlaki belirsizlik
  if (
    (sym.genres.includes("horror") || sym.genres.includes("thriller")) &&
    (dna.mood ?? 5) <= 3 &&
    (dna.complexity ?? 0) >= 6
  ) {
    addTag("Ahlaki Belirsizlik", 0.5, "heuristic");
  }

  // Step 6: Convert to array, sort by weight descending, clamp to top 5
  if (acc.size === 0) return [];

  return Array.from(acc.entries())
    .map(([tag, { weight, source }]) => ({ tag, weight, source }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);
}
