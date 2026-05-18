/**
 * FAZ 5.2 — Item-item CF.
 *
 * Lookup stratejisi (oncelik sirasi):
 *   1. item_neighbors tablosu, source='movielens-100k'  (offline ALS — en guvenilir)
 *   2. Embedding-based fallback: pgvector kNN (mevcut davranis)
 *
 * Cache: in-memory neighbor cache (TTL 10dk, source bazinda key) — ayni request
 * icerisinde ayni item icin tekrar DB/pgvector cagirmamak icin.
 */

import { getEmbedding, findSimilar, type EmbeddingScope } from "@/lib/cache/embeddings";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { temporalWeight } from "./temporalWeights";

interface NeighborEntry {
  extId: string;
  score: number; // 0-1
}

interface CacheEntry {
  expiresAt: number;
  neighbors: NeighborEntry[];
}

const NEIGHBOR_CACHE = new Map<string, CacheEntry>();
const NEIGHBOR_TTL_MS = 10 * 60 * 1000;

/** Cache key'e source dahil — movielens ve embedding sonuclari ayri tutulur. */
function cacheKey(
  scope: EmbeddingScope,
  extId: string,
  limit: number,
  source: "movielens" | "embedding",
): string {
  return `${scope}|${extId}|${limit}|${source}`;
}

/**
 * item_neighbors tablosundan (source='movielens-100k') neighbor listesi cek.
 * Tablo bos veya eslesen satir yoksa null doner (embedding fallback tetiklenir).
 */
async function getNeighborsFromDB(
  scope: EmbeddingScope,
  extId: string,
  limit: number,
): Promise<NeighborEntry[] | null> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return null;

    // W20-fix: Hem eski (movielens-100k) hem yeni (movielens-25m) source'u destekle
    const { data, error } = await sb
      .from("item_neighbors")
      .select("neighbors")
      .eq("scope", scope)
      .eq("item_ext_id", extId)
      .in("source", ["movielens-100k", "movielens-25m"])
      .order("source", { ascending: false }) // movielens-25m öncelikli
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;

    const raw = data.neighbors as { ext_id: string; score: number }[];
    if (!Array.isArray(raw) || raw.length === 0) return null;

    return raw.slice(0, limit).map((n) => ({
      extId: n.ext_id,
      score: Math.max(0, Math.min(1, n.score)),
    }));
  } catch {
    return null;
  }
}

/**
 * Embedding-based neighbor listesi (mevcut pgvector fallback).
 */
async function getNeighborsFromEmbedding(
  scope: EmbeddingScope,
  extId: string,
  limit: number,
): Promise<NeighborEntry[]> {
  const embedding = await getEmbedding(scope, extId);
  if (!embedding) return [];

  const similar = await findSimilar(scope, embedding, {
    limit,
    excludeExtIds: [extId],
  });
  return similar.map((s) => ({
    extId: s.extId,
    score: Math.max(0, Math.min(1, s.similarity)),
  }));
}

/**
 * Bir item icin kNN neighbor listesi.
 *
 * Once item_neighbors tablosunu (MovieLens ALS) dener; bulamazsa
 * embedding-based pgvector kNN ile devam eder.
 * Return tipi ve signature degismemistir — downstream kod etkilenmez.
 */
export async function getItemNeighbors(
  scope: EmbeddingScope,
  extId: string,
  limit = 50,
): Promise<NeighborEntry[]> {
  // --- 1. MovieLens cache hit ---
  const mlKey = cacheKey(scope, extId, limit, "movielens");
  const mlHit = NEIGHBOR_CACHE.get(mlKey);
  if (mlHit && mlHit.expiresAt > Date.now()) return mlHit.neighbors;

  // --- 2. MovieLens DB lookup ---
  const dbNeighbors = await getNeighborsFromDB(scope, extId, limit);
  if (dbNeighbors !== null) {
    NEIGHBOR_CACHE.set(mlKey, {
      expiresAt: Date.now() + NEIGHBOR_TTL_MS,
      neighbors: dbNeighbors,
    });
    return dbNeighbors;
  }

  // --- 3. Embedding fallback cache hit ---
  const embKey = cacheKey(scope, extId, limit, "embedding");
  const embHit = NEIGHBOR_CACHE.get(embKey);
  if (embHit && embHit.expiresAt > Date.now()) return embHit.neighbors;

  // --- 4. Embedding fallback (pgvector kNN) ---
  const embNeighbors = await getNeighborsFromEmbedding(scope, extId, limit);
  NEIGHBOR_CACHE.set(embKey, {
    expiresAt: Date.now() + NEIGHBOR_TTL_MS,
    neighbors: embNeighbors,
  });
  return embNeighbors;
}

export interface UserHistoryItem {
  extId: string;
  rating: number; // 1-10
  /** T5: Puanlama/ekleme tarihi — temporal decay için. */
  ratedAt?: string | null;
}

/**
 * cfScore(candidate): user history'sindeki her item'ın neighbor listesinde
 * candidateExtId varsa o neighbor.score × normalized_rating toplamı.
 *
 * W21: bipolar normalization. rating 1-10 → -0.8..+1.0 range
 * rating 5 = neutral, low ratings produce negative signal (anti-similar filter)
 * Skor -1..+1 arası (negatif = uzaklaştırıcı sinyal).
 */
export async function cfScore(
  history: UserHistoryItem[],
  scope: EmbeddingScope,
  candidateExtId: string,
): Promise<number> {
  if (history.length === 0) return 0;

  // History'deki her item için neighbor'ları topla (kullanıcının izlediği item'lar
  // tek başına ~ 50 neighbor çeker; 50 item için 2500 neighbor — paralelle çek)
  const neighborLists = await Promise.all(
    history.map((h) => getItemNeighbors(scope, h.extId, 50)),
  );

  let weightedScore = 0;
  let weightTotal = 0;

  for (let i = 0; i < history.length; i++) {
    // W21: bipolar normalization. rating 1-10 → -0.8..+1.0 range
    // rating 5 = neutral, low ratings produce negative signal (anti-similar filter)
    const ratingNorm = history[i].rating != null ? (history[i].rating - 5) / 5 : 0;
    // T5: temporal decay — yeni puanlamalar daha ağırlıklı
    const tw = temporalWeight(history[i].ratedAt);
    const neighbor = neighborLists[i].find((n) => n.extId === candidateExtId);
    if (neighbor) {
      weightedScore += neighbor.score * ratingNorm * tw;
    }
  }

  const threshold = 3.0;
  return Math.max(-1, Math.min(1, weightedScore / threshold));
}

/**
 * Toplu cfScore — N candidate için tek seferde neighbor listelerini paylaşır.
 * W21: bipolar normalization. rating 1-10 → -0.8..+1.0 range
 * rating 5 = neutral, low ratings produce negative signal (anti-similar filter)
 * Geri dönüş: candidate extId → score (-1..+1).
 */
export async function cfScoreBatch(
  history: UserHistoryItem[],
  scope: EmbeddingScope,
  candidateExtIds: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (history.length === 0 || candidateExtIds.length === 0) {
    candidateExtIds.forEach((c) => out.set(c, 0));
    return out;
  }

  const neighborLists = await Promise.all(
    history.map((h) => getItemNeighbors(scope, h.extId, 50)),
  );

  // candidateExtId → toplam ağırlıklı skor
  const candidateSet = new Set(candidateExtIds);
  const sums = new Map<string, number>();
  let weightTotal = 0;

  for (let i = 0; i < history.length; i++) {
    // W21: bipolar normalization. rating 1-10 → -0.8..+1.0 range
    // rating 5 = neutral, low ratings produce negative signal (anti-similar filter)
    const ratingNorm = history[i].rating != null ? (history[i].rating - 5) / 5 : 0;
    // T5: temporal decay — yeni puanlamalar daha ağırlıklı
    const tw = temporalWeight(history[i].ratedAt);
    for (const neighbor of neighborLists[i]) {
      if (!candidateSet.has(neighbor.extId)) continue;
      sums.set(neighbor.extId, (sums.get(neighbor.extId) ?? 0) + neighbor.score * ratingNorm * tw);
    }
  }

  for (const cand of candidateExtIds) {
    const raw = sums.get(cand) ?? 0;
    // CRITICAL FIX: Don't divide by the entire history's weight sum.
    // A raw score of 2.5 means the candidate was highly similar to 3+ highly rated movies.
    // We normalize against a threshold of 3.0 to let good CF candidates reach 1.0.
    const threshold = 3.0; 
    out.set(cand, Math.max(-1, Math.min(1, raw / threshold)));
  }
  return out;
}

/** Cache temizlemek için (test/admin amaçlı). */
export function clearNeighborCache(): void {
  NEIGHBOR_CACHE.clear();
}
