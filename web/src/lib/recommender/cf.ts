/**
 * FAZ 5.2 — Item-item CF (embedding-based).
 *
 * MovieLens import pipeline ilerde gelecek; şimdilik mevcut embeddings tablosundan
 * kNN ile basit "neighbor" çıkarımı + user-history ağırlıklandırması yapıyoruz.
 *
 * Stratejisi:
 *   - Item X için neighbors = pgvector top-K (aynı scope)
 *   - User history (rated ≥ 6) için her item'ın neighbor'larında candidate aranır
 *   - cfScore(candidate) = sum(user_rating × neighbor_score) / sum(user_rating)
 *
 * Cache: in-memory neighbor cache (TTL 10dk) — aynı request içinde aynı item için
 * tekrar pgvector çağırmamak için.
 */

import { getEmbedding, findSimilar, type EmbeddingScope } from "@/lib/cache/embeddings";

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

function cacheKey(scope: EmbeddingScope, extId: string, limit: number): string {
  return `${scope}|${extId}|${limit}`;
}

/**
 * Bir item için kNN neighbor listesi.
 * scope içinde embedding olan ve excludeExtIds dışındaki en yakın N item.
 */
export async function getItemNeighbors(
  scope: EmbeddingScope,
  extId: string,
  limit = 50,
): Promise<NeighborEntry[]> {
  const key = cacheKey(scope, extId, limit);
  const hit = NEIGHBOR_CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.neighbors;

  const embedding = await getEmbedding(scope, extId);
  if (!embedding) {
    NEIGHBOR_CACHE.set(key, { expiresAt: Date.now() + NEIGHBOR_TTL_MS, neighbors: [] });
    return [];
  }

  const similar = await findSimilar(scope, embedding, {
    limit,
    excludeExtIds: [extId],
  });
  const neighbors: NeighborEntry[] = similar.map((s) => ({
    extId: s.extId,
    score: Math.max(0, Math.min(1, s.similarity)),
  }));

  NEIGHBOR_CACHE.set(key, { expiresAt: Date.now() + NEIGHBOR_TTL_MS, neighbors });
  return neighbors;
}

export interface UserHistoryItem {
  extId: string;
  rating: number; // 1-10
}

/**
 * cfScore(candidate): user history'sindeki her item'ın neighbor listesinde
 * candidateExtId varsa o neighbor.score × normalized_rating toplamı.
 *
 * Skor 0-1 arası normalize.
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
    const ratingNorm = history[i].rating / 10; // 0-1
    const neighbor = neighborLists[i].find((n) => n.extId === candidateExtId);
    if (neighbor) {
      weightedScore += neighbor.score * ratingNorm;
    }
    weightTotal += ratingNorm;
  }

  if (weightTotal === 0) return 0;
  return Math.max(0, Math.min(1, weightedScore / weightTotal));
}

/**
 * Toplu cfScore — N candidate için tek seferde neighbor listelerini paylaşır.
 * Geri dönüş: candidate extId → score (0-1).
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
    const ratingNorm = history[i].rating / 10;
    weightTotal += ratingNorm;
    for (const neighbor of neighborLists[i]) {
      if (!candidateSet.has(neighbor.extId)) continue;
      sums.set(neighbor.extId, (sums.get(neighbor.extId) ?? 0) + neighbor.score * ratingNorm);
    }
  }

  for (const cand of candidateExtIds) {
    const raw = sums.get(cand) ?? 0;
    out.set(cand, weightTotal > 0 ? Math.max(0, Math.min(1, raw / weightTotal)) : 0);
  }
  return out;
}

/** Cache temizlemek için (test/admin amaçlı). */
export function clearNeighborCache(): void {
  NEIGHBOR_CACHE.clear();
}
