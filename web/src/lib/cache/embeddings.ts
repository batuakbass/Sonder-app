import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type EmbeddingScope = "movie" | "series" | "music" | "book" | "person";

export interface EmbeddingRecord {
  scope: EmbeddingScope;
  extId: string;
  embedding: number[];
  textUsed?: string;
  modelVersion?: string;
}

export interface SimilarItem {
  scope: EmbeddingScope;
  extId: string;
  /** 0-2 cosine distance (0 = identical, 2 = opposite). Convert to similarity = 1 - distance/2. */
  distance: number;
  similarity: number;
}

function serializeVector(arr: number[]): string {
  return "[" + arr.join(",") + "]";
}

/** Tek embedding upsert (model_version varsayılan text-embedding-004). */
export async function upsertEmbedding(record: EmbeddingRecord): Promise<boolean> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return false;

    const { error } = await sb.from("embeddings").upsert({
      scope: record.scope,
      ext_id: record.extId,
      embedding: serializeVector(record.embedding),
      text_used: record.textUsed ?? null,
      model_version: record.modelVersion ?? "text-embedding-004",
    });

    if (error) {
      console.error("[embeddings] upsertEmbedding error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[embeddings] upsertEmbedding exception:", err);
    return false;
  }
}

/** Toplu embedding upsert. */
export async function upsertEmbeddingsBatch(records: EmbeddingRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return 0;

    const rows = records.map((r) => ({
      scope: r.scope,
      ext_id: r.extId,
      embedding: serializeVector(r.embedding),
      text_used: r.textUsed ?? null,
      model_version: r.modelVersion ?? "text-embedding-004",
    }));

    const { error, count } = await sb
      .from("embeddings")
      .upsert(rows, { count: "exact" });

    if (error) {
      console.error("[embeddings] upsertEmbeddingsBatch error:", error.message);
      return 0;
    }
    return count ?? records.length;
  } catch (err) {
    console.error("[embeddings] upsertEmbeddingsBatch exception:", err);
    return 0;
  }
}

/** Bir scope için ext_id ile embedding çek. */
export async function getEmbedding(
  scope: EmbeddingScope,
  extId: string
): Promise<number[] | null> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return null;

    const { data, error } = await sb
      .from("embeddings")
      .select("embedding")
      .eq("scope", scope)
      .eq("ext_id", extId)
      .single();

    if (error || !data) return null;
    // Supabase may return as array or as string depending on driver version
    const raw = data.embedding;
    if (Array.isArray(raw)) return raw as number[];
    if (typeof raw === "string") {
      return JSON.parse(raw) as number[];
    }
    return null;
  } catch (err) {
    console.error("[embeddings] getEmbedding exception:", err);
    return null;
  }
}

/**
 * pgvector ile kNN: bir embedding'e en yakın N item.
 * Aynı scope içinde arar (ör. movie → movie).
 * `excludeExtIds` ile kullanıcının zaten gördüğü item'lar dışlanabilir.
 */
export async function findSimilar(
  scope: EmbeddingScope,
  queryEmbedding: number[],
  options?: {
    limit?: number;
    excludeExtIds?: string[];
    maxDistance?: number;
  }
): Promise<SimilarItem[]> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return [];

    const limit = options?.limit ?? 50;
    const excludeExtIds = options?.excludeExtIds ?? [];
    const maxDistance = options?.maxDistance ?? 2.0;

    const { data, error } = await sb.rpc("search_similar_embeddings", {
      query_embedding: serializeVector(queryEmbedding),
      search_scope: scope,
      match_limit: limit,
      exclude_ext_ids: excludeExtIds,
      max_distance: maxDistance,
    });

    if (error) {
      console.error("[embeddings] findSimilar error:", error.message);
      return [];
    }
    if (!data) return [];

    return (data as { scope: string; ext_id: string; distance: number }[]).map(
      (row) => ({
        scope: row.scope as EmbeddingScope,
        extId: row.ext_id,
        distance: row.distance,
        similarity: 1 - row.distance / 2,
      })
    );
  } catch (err) {
    console.error("[embeddings] findSimilar exception:", err);
    return [];
  }
}

/**
 * Cross-scope arama (ör. user'ın film centroid'ine en yakın 20 müzik).
 */
export async function findSimilarCrossScope(
  targetScope: EmbeddingScope,
  queryEmbedding: number[],
  options?: { limit?: number; maxDistance?: number }
): Promise<SimilarItem[]> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return [];

    const limit = options?.limit ?? 50;
    const maxDistance = options?.maxDistance ?? 2.0;

    const { data, error } = await sb.rpc("search_similar_embeddings_cross", {
      query_embedding: serializeVector(queryEmbedding),
      target_scope: targetScope,
      match_limit: limit,
      max_distance: maxDistance,
    });

    if (error) {
      console.error("[embeddings] findSimilarCrossScope error:", error.message);
      return [];
    }
    if (!data) return [];

    return (data as { scope: string; ext_id: string; distance: number }[]).map(
      (row) => ({
        scope: row.scope as EmbeddingScope,
        extId: row.ext_id,
        distance: row.distance,
        similarity: 1 - row.distance / 2,
      })
    );
  } catch (err) {
    console.error("[embeddings] findSimilarCrossScope exception:", err);
    return [];
  }
}

/** Kullanıcı centroid'ini kaydet/güncelle. */
export async function setUserCentroid(
  userId: string,
  scope: EmbeddingScope,
  embedding: number[],
  sourceCount: number
): Promise<boolean> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return false;

    const { error } = await sb.from("user_centroids").upsert({
      user_id: userId,
      scope,
      embedding: serializeVector(embedding),
      source_count: sourceCount,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      console.error("[embeddings] setUserCentroid error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[embeddings] setUserCentroid exception:", err);
    return false;
  }
}

/** Kullanıcı centroid'ini oku. */
export async function getUserCentroid(
  userId: string,
  scope: EmbeddingScope
): Promise<{ embedding: number[]; sourceCount: number } | null> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return null;

    const { data, error } = await sb
      .from("user_centroids")
      .select("embedding, source_count")
      .eq("user_id", userId)
      .eq("scope", scope)
      .single();

    if (error || !data) return null;

    const raw = data.embedding;
    let embedding: number[];
    if (Array.isArray(raw)) {
      embedding = raw as number[];
    } else if (typeof raw === "string") {
      embedding = JSON.parse(raw) as number[];
    } else {
      return null;
    }

    return { embedding, sourceCount: data.source_count as number };
  } catch (err) {
    console.error("[embeddings] getUserCentroid exception:", err);
    return null;
  }
}

/** Bir scope için birden fazla ext_id ile toplu embedding çek. */
export async function getEmbeddingsBatch(
  scope: EmbeddingScope,
  extIds: string[]
): Promise<Map<string, number[]>> {
  const map = new Map<string, number[]>();
  if (extIds.length === 0) return map;
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return map;

    const { data, error } = await sb
      .from("embeddings")
      .select("ext_id, embedding")
      .eq("scope", scope)
      .in("ext_id", extIds);

    if (error || !data) return map;

    for (const row of data) {
      const raw = row.embedding;
      let val: number[] | null = null;
      if (Array.isArray(raw)) {
        val = raw as number[];
      } else if (typeof raw === "string") {
        try {
          val = JSON.parse(raw) as number[];
        } catch {
          val = null;
        }
      }
      if (val) {
        map.set(row.ext_id, val);
      }
    }
  } catch (err) {
    console.error("[embeddings] getEmbeddingsBatch exception:", err);
  }
  return map;
}

