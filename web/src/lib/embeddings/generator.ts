/**
 * Wave 16 — Embedding generator for a user's movie/series library.
 *
 * Fetches items that have DNA but no embedding yet, generates embeddings in
 * 50-item batches, and bulk-upserts to the embeddings table.
 *
 * Uses the existing embedTextBuilder helpers (buildMovieEmbedText /
 * buildSeriesEmbedText) so embed text format is consistent with embedItem.ts.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { embedTexts } from "@/lib/external/geminiEmbed";
import { upsertEmbeddingsBatch } from "@/lib/cache/embeddings";
import {
  buildMovieEmbedText,
  buildSeriesEmbedText,
  type MovieEmbedInput,
  type SeriesEmbedInput,
} from "@/lib/recommender/embedTextBuilder";

const BATCH_SIZE = 50;
const EMBEDDING_VERSION = "gemini-text-embedding-004-v1";

interface LibraryRow {
  tmdb_id: number;
  title: string;
  dna: unknown;
  genres: string[] | null;
}

/**
 * Build a human-readable embedding text from a library row's DNA + metadata.
 * Delegates to the shared embedTextBuilder helpers.
 */
export function buildEmbeddingText(
  dna: unknown,
  title: string,
  extra?: { genres?: string[]; tags?: string[] }
): string {
  // Coerce dna to the expected shape — only use known numeric/array fields
  const d =
    dna !== null && typeof dna === "object"
      ? (dna as Record<string, unknown>)
      : {};

  const input: MovieEmbedInput = {
    title,
    genres: extra?.genres,
    dna: {
      pacing: typeof d["pacing"] === "number" ? d["pacing"] : undefined,
      mood: typeof d["mood"] === "number" ? d["mood"] : undefined,
      complexity: typeof d["complexity"] === "number" ? d["complexity"] : undefined,
      visuality: typeof d["visuality"] === "number" ? d["visuality"] : undefined,
      atmosphere: Array.isArray(d["atmosphere"]) ? (d["atmosphere"] as string[]) : undefined,
      themes: Array.isArray(d["themes"]) ? (d["themes"] as string[]) : undefined,
      cinematography: Array.isArray(d["cinematography"])
        ? (d["cinematography"] as string[])
        : undefined,
    },
  };
  return buildMovieEmbedText(input);
}

/**
 * Generate and store embeddings for all library items that have DNA but no
 * embedding yet. Returns how many were generated vs skipped (already exist).
 */
export async function generateEmbeddingsForUser(
  userId: string,
  scope: "movies" | "series" | "music"
): Promise<{ generated: number; skipped: number }> {
  if (scope === "music") {
    // Music embeddings require Spotify/Deezer metadata not available in this path.
    // The embedItem Inngest function handles music embeds individually.
    console.log("[generator] music scope skipped — use embedItem worker");
    return { generated: 0, skipped: 0 };
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    console.warn("[generator] Supabase admin unavailable");
    return { generated: 0, skipped: 0 };
  }

  const tableName = scope; // "movies" | "series"
  const embeddingScope = scope === "movies" ? "movie" : "series";

  // 1. Fetch all items with DNA for this user
  const { data: rows, error: rowsErr } = await sb
    .from(tableName)
    .select("tmdb_id, title, dna, genres")
    .eq("user_id", userId)
    .not("dna", "is", null);

  if (rowsErr) {
    console.error("[generator] fetch rows error:", rowsErr.message);
    return { generated: 0, skipped: 0 };
  }

  const items = (rows ?? []) as LibraryRow[];
  if (items.length === 0) return { generated: 0, skipped: 0 };

  // 2. Find which ext_ids already have embeddings
  const allExtIds = items.map((r) => String(r.tmdb_id));
  const { data: existingRows } = await sb
    .from("embeddings")
    .select("ext_id")
    .eq("scope", embeddingScope)
    .in("ext_id", allExtIds);

  const existingSet = new Set<string>(
    (existingRows ?? []).map((r: { ext_id: string }) => r.ext_id)
  );

  // 3. Filter to items that need embeddings
  const needsEmbed = items.filter((r) => !existingSet.has(String(r.tmdb_id)));

  if (needsEmbed.length === 0) {
    return { generated: 0, skipped: items.length };
  }

  let generated = 0;

  // 4. Process in batches
  for (let i = 0; i < needsEmbed.length; i += BATCH_SIZE) {
    const batch = needsEmbed.slice(i, i + BATCH_SIZE);

    const texts = batch.map((row) => {
      const genres =
        Array.isArray(row.genres) ? (row.genres as string[]) : undefined;

      if (scope === "series") {
        const input: SeriesEmbedInput = {
          title: row.title,
          genres,
          dna: (() => {
            const d =
              row.dna !== null && typeof row.dna === "object"
                ? (row.dna as Record<string, unknown>)
                : {};
            return {
              pacing: typeof d["pacing"] === "number" ? d["pacing"] : undefined,
              mood: typeof d["mood"] === "number" ? d["mood"] : undefined,
              complexity:
                typeof d["complexity"] === "number" ? d["complexity"] : undefined,
              visuality:
                typeof d["visuality"] === "number" ? d["visuality"] : undefined,
              atmosphere: Array.isArray(d["atmosphere"])
                ? (d["atmosphere"] as string[])
                : undefined,
              themes: Array.isArray(d["themes"])
                ? (d["themes"] as string[])
                : undefined,
              cinematography: Array.isArray(d["cinematography"])
                ? (d["cinematography"] as string[])
                : undefined,
            };
          })(),
        };
        return buildSeriesEmbedText(input);
      }
      return buildEmbeddingText(row.dna, row.title, { genres });
    });

    let vectors: number[][];
    try {
      vectors = await embedTexts(texts);
    } catch (err) {
      console.error(
        `[generator] embedTexts failed for batch ${i}-${i + batch.length}:`,
        err
      );
      continue;
    }

    const records = batch
      .map((row, j) => ({
        scope: embeddingScope as "movie" | "series",
        extId: String(row.tmdb_id),
        embedding: vectors[j],
        modelVersion: EMBEDDING_VERSION,
        textUsed: texts[j].slice(0, 500),
      }))
      .filter((r) => r.embedding && r.embedding.length > 0);

    const saved = await upsertEmbeddingsBatch(records);
    generated += saved;
  }

  return { generated, skipped: items.length - needsEmbed.length };
}
