/**
 * FAZ 5.1/5.2 — User centroid recompute.
 *
 * Bir kullanıcının verilen scope'taki (movie/series/music/book) rated item'larının
 * (rating ≥ 6) embedding'lerini Supabase'den çekip ortalama (mean) vektör hesaplar,
 * `user_centroids` tablosuna yazar.
 *
 * Eksik embedding'ler için ayrı `embed.item.requested` event tetiklemez — bu işi
 * caller (recompute endpoint) önceden yapmış olmalı. Bu worker pür "topla + ortala".
 */

import { inngest } from "../client";
import type { CentroidRecomputePayload } from "../types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getEmbedding, setUserCentroid } from "@/lib/cache/embeddings";
import { averageVectors } from "@/lib/recommender/cosine";

interface RatedItemRow {
  tmdb_id?: number;
  ext_id?: string;
  external_id?: string;
  rating: number;
}

function extractExtId(scope: string, row: RatedItemRow): string | null {
  if (scope === "movie" || scope === "series") {
    return typeof row.tmdb_id === "number" ? String(row.tmdb_id) : null;
  }
  if (scope === "book") {
    return (row.external_id ?? row.ext_id ?? null) as string | null;
  }
  if (scope === "music") {
    return (row.ext_id ?? row.external_id ?? null) as string | null;
  }
  return null;
}

async function fetchUserRatedItems(
  userId: string,
  scope: CentroidRecomputePayload["scope"],
): Promise<Array<{ extId: string; rating: number }>> {
  const sb = getSupabaseAdmin();
  if (!sb) return [];

  if (scope === "movie") {
    const { data } = await sb
      .from("movies")
      .select("tmdb_id, rating")
      .eq("user_id", userId)
      .gte("rating", 6)
      .limit(500);
    if (!data) return [];
    return data
      .map((r) => {
        const extId = extractExtId("movie", r as RatedItemRow);
        return extId ? { extId, rating: r.rating as number } : null;
      })
      .filter((x): x is { extId: string; rating: number } => x !== null);
  }

  if (scope === "series") {
    const { data } = await sb
      .from("series")
      .select("tmdb_id, rating")
      .eq("user_id", userId)
      .gte("rating", 6)
      .limit(500);
    if (!data) return [];
    return data
      .map((r) => {
        const extId = extractExtId("series", r as RatedItemRow);
        return extId ? { extId, rating: r.rating as number } : null;
      })
      .filter((x): x is { extId: string; rating: number } => x !== null);
  }

  if (scope === "book") {
    const { data } = await sb
      .from("books")
      .select("external_id, rating")
      .eq("user_id", userId)
      .gte("rating", 6)
      .limit(500);
    if (!data) return [];
    return data
      .map((r) => {
        const extId = extractExtId("book", r as RatedItemRow);
        return extId ? { extId, rating: r.rating as number } : null;
      })
      .filter((x): x is { extId: string; rating: number } => x !== null);
  }

  // music: kararlı bir music_tracks tablosu yok — caller centroid update'i
  // önce embed pipeline'ı kurduktan sonra tetiklemeli.
  return [];
}

export const recomputeUserCentroidFn = inngest.createFunction(
  {
    id: "recompute-user-centroid",
    retries: 1,
    concurrency: { limit: 5 },
    triggers: [{ event: "centroid.recompute.requested" }],
  },
  async ({ event, step }) => {
    const { userId, scope } = event.data as CentroidRecomputePayload;

    const rated = await step.run("fetch-rated", async () =>
      fetchUserRatedItems(userId, scope),
    );

    if (rated.length === 0) {
      return { ok: false, reason: "no_rated_items" };
    }

    const embeddings = await step.run("fetch-embeddings", async () => {
      const out: number[][] = [];
      // Sequential yeter (cache hit hızlı); 500'den çok değil
      for (const item of rated) {
        const e = await getEmbedding(scope, item.extId);
        if (Array.isArray(e) && e.length > 0) out.push(e);
      }
      return out;
    });

    if (embeddings.length === 0) {
      return { ok: false, reason: "no_embeddings" };
    }

    const mean = averageVectors(embeddings);
    if (mean.length === 0) {
      return { ok: false, reason: "averaging_failed" };
    }

    const saved = await step.run("save-centroid", async () =>
      setUserCentroid(userId, scope, mean, embeddings.length),
    );

    return {
      ok: saved,
      sourceCount: embeddings.length,
      ratedCount: rated.length,
      missing: rated.length - embeddings.length,
    };
  },
);
