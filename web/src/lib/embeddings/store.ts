/**
 * Embedding batch lookup — tek sorgu ile birden fazla extId'nin embedding'ini çeker.
 *
 * Tablo şeması (0007_pgvector_embeddings.sql):
 *   embeddings(scope TEXT, ext_id TEXT, embedding vector(768), ...)
 *   PRIMARY KEY (scope, ext_id)
 *
 * Neden batch?
 *   discoverPipeline.ts'de her aday için ayrı getEmbedding() çağrısı N+1 sorunu
 *   yaratır (50 aday → 50 query). Bu fonksiyon tek sorguda hepsini getirir.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Bir scope için birden fazla extId'yi tek sorguda çeker.
 *
 * @param scope  Embedding scope'u (ör. "movie", "series")
 * @param extIds Sorgulanacak ext_id listesi
 * @returns      extId → number[] embedding Map'i (bulunamayan id'ler eksik kalır)
 */
export async function getEmbeddingsBatch(
  scope: string,
  extIds: string[],
): Promise<Map<string, number[]>> {
  if (extIds.length === 0) return new Map();

  const sb = getSupabaseAdmin();
  if (!sb) {
    console.warn("[embeddings/store] Supabase admin bağlantısı yok — batch lookup atlanıyor");
    return new Map();
  }

  try {
    const { data, error } = await sb
      .from("embeddings")
      .select("ext_id, embedding")
      .eq("scope", scope)
      .in("ext_id", extIds);

    if (error) {
      console.warn("[embeddings/store] getEmbeddingsBatch sorgu hatası:", error.message);
      return new Map();
    }

    const result = new Map<string, number[]>();
    (data ?? []).forEach((row: { ext_id: string; embedding: unknown }) => {
      if (!row.embedding) return;
      // Supabase driver vector tipi: array ya da string olarak döner
      const raw = row.embedding;
      let vec: number[];
      if (Array.isArray(raw)) {
        vec = raw as number[];
      } else if (typeof raw === "string") {
        try {
          vec = JSON.parse(raw) as number[];
        } catch {
          return;
        }
      } else {
        return;
      }
      result.set(row.ext_id, vec);
    });

    return result;
  } catch (err) {
    console.warn("[embeddings/store] getEmbeddingsBatch beklenmeyen hata:", err);
    return new Map();
  }
}
