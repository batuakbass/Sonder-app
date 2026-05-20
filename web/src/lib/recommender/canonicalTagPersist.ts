/**
 * canonicalTagPersist.ts
 *
 * Server-side, fire-and-survive helper that derives canonical tags for a
 * single item and upserts them into the `item_themes` table.
 *
 * Called from:
 *   - app/api/movies/analyze-dna/route.ts (after single DNA is finalized)
 *   - app/api/series/analyze-dna/route.ts
 *   - lib/dna/batchAnalyze.ts             (after batch DNA results are clamped)
 *   - inngest/functions/backfillCanonicalTags.ts (backfill from existing dna_profiles)
 *
 * Best-effort: any error is logged and swallowed. The DNA response path
 * MUST NOT be broken by tag persistence failures.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  getMovieKeywords,
  getSeriesKeywords,
  type TmdbKeyword,
} from "@/lib/external/tmdb";
import {
  extractMovieSymbolic,
  extractSeriesSymbolic,
  type TmdbDetailLike,
} from "@/lib/recommender/symbolicFeatures";
import { deriveCanonicalTags } from "@/lib/recommender/canonicalTagDeriver";

const TMDB_BASE = "https://api.themoviedb.org/3";

interface DnaForPersist {
  themes?: string[];
  atmosphere?: string[];
  cinematography?: string[];
  pacing?: number;
  mood?: number;
  complexity?: number;
  visuality?: number;
}

async function fetchTmdbDetail(
  tmdbId: number,
  apiKey: string,
  scope: "movie" | "series"
): Promise<TmdbDetailLike | null> {
  const path = scope === "movie" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  try {
    const res = await fetch(
      `${TMDB_BASE}/${path}?api_key=${apiKey}&language=en-US`,
      { next: { revalidate: 86400 } }
    );
    if (!res.ok) return null;
    return (await res.json()) as TmdbDetailLike;
  } catch {
    return null;
  }
}

export interface PersistCanonicalTagsOptions {
  /**
   * Pre-fetched TMDB details + keywords. If provided, no extra TMDB call is made.
   * Used by analyze-dna route which already has these in scope.
   */
  preFetched?: {
    details: TmdbDetailLike | null;
    keywords: TmdbKeyword[];
  };
}

/**
 * Derive canonical tags from (dna + TMDB metadata + symbolic heuristics) and
 * upsert them into `item_themes`. Never throws; logs failures.
 */
export async function persistCanonicalTags(
  scope: "movie" | "series",
  tmdbId: number,
  dna: DnaForPersist,
  options: PersistCanonicalTagsOptions = {}
): Promise<void> {
  try {
    if (!tmdbId || !Number.isFinite(tmdbId)) return;

    const tmdbKey =
      process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;

    let details: TmdbDetailLike | null = null;
    let keywords: TmdbKeyword[] = [];

    if (options.preFetched) {
      details = options.preFetched.details;
      keywords = options.preFetched.keywords;
    } else if (tmdbKey) {
      const keywordsFn = scope === "movie" ? getMovieKeywords : getSeriesKeywords;
      const [d, k] = await Promise.all([
        fetchTmdbDetail(tmdbId, tmdbKey, scope),
        keywordsFn(tmdbId).catch(() => [] as TmdbKeyword[]),
      ]);
      details = d;
      keywords = k;
    }

    // Symbolic gracefully handles details=null (returns sensible defaults)
    const symbolic =
      scope === "movie"
        ? extractMovieSymbolic(details, keywords)
        : extractSeriesSymbolic(details, keywords);

    const derived = deriveCanonicalTags({
      dna,
      tmdbKeywords: keywords,
      symbolic,
      scope,
    });

    if (derived.length === 0) return;

    const sb = getSupabaseAdmin();
    if (!sb) {
      console.warn(
        `[canonicalTagPersist] supabase admin unavailable; skipping upsert for ${scope}/${tmdbId}`
      );
      return;
    }

    const rows = derived.map((d) => ({
      scope,
      ext_id: String(tmdbId),
      canonical_tag: d.tag,
      source: d.source,
      weight: d.weight,
    }));

    const { error } = await sb
      .from("item_themes")
      .upsert(rows, {
        onConflict: "scope,ext_id,canonical_tag",
        ignoreDuplicates: false,
      });

    if (error) {
      console.warn(
        `[canonicalTagPersist] upsert error for ${scope}/${tmdbId}: ${error.message}`
      );
    }
  } catch (err) {
    console.warn(
      `[canonicalTagPersist] unexpected error for ${scope}/${tmdbId}:`,
      err instanceof Error ? err.message : err
    );
  }
}
