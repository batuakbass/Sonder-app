/**
 * centroidCache — userCentroidUniversal için in-memory LRU cache.
 *
 * TTL: 7 gün. LRU kapasitesi: 200 entry.
 * Invalidation:
 *   - Manuel: invalidateCentroid(userId, scope?) — kullanıcı bir film/dizi oyladığında
 *     çağrılmalı (Wave 9 entegrasyonuna kadar caller sorumluluğunda).
 *   - TTL dolduğunda otomatik eviction.
 *
 * Pattern: external.ts'deki memoryCache ile aynı insertion-ordered Map LRU yaklaşımı.
 */

import type { UniversalDna } from "@/lib/recommender/universalDna";

// ── Sabitler ──────────────────────────────────────────────────────────────────

const LRU_MAX = 200;
const LRU_EVICT = 50;
const TTL_MS = 7 * 86_400_000; // 7 gün

// ── In-memory LRU (insertion-ordered Map) ────────────────────────────────────

interface CacheEntry {
  value: UniversalDna;
  at: number;
}

// insertion-ordered Map — en eski key ilk sıradadır (eviction için)
const centroidCache = new Map<string, CacheEntry>();

function lruGet(key: string): UniversalDna | null {
  const entry = centroidCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > TTL_MS) {
    centroidCache.delete(key);
    return null;
  }
  // Recency güncelle: sil + yeniden ekle → Map sonuna taşır
  centroidCache.delete(key);
  centroidCache.set(key, entry);
  return entry.value;
}

function lruSet(key: string, value: UniversalDna): void {
  // Kapasite kontrolü — eski kayıtları at
  if (centroidCache.size >= LRU_MAX && !centroidCache.has(key)) {
    let evicted = 0;
    for (const oldKey of centroidCache.keys()) {
      centroidCache.delete(oldKey);
      evicted++;
      if (evicted >= LRU_EVICT) break;
    }
  }
  centroidCache.set(key, { value, at: Date.now() });
}

// ── Public API ────────────────────────────────────────────────────────────────

export type CentroidScope = "movies" | "series" | "music" | "cross-domain";

/**
 * Belirli bir scope veya kullanıcıya ait tüm scope'ları cache'den temizler.
 *
 * Çağırılması gereken yerler (Wave 9'a kadar manuel):
 *   - rateMovie / rateSeries / rateBook → invalidateCentroid(userId, "movies"|"series"|"cross-domain")
 *   - Kullanıcı hesap sıfırlama → invalidateCentroid(userId) (tüm scope)
 */
export function invalidateCentroid(userId: string, scope?: CentroidScope): void {
  if (scope) {
    centroidCache.delete(`${userId}:${scope}`);
  } else {
    // Tüm scope'ları temizle
    (["movies", "series", "music", "cross-domain"] as CentroidScope[]).forEach((s) =>
      centroidCache.delete(`${userId}:${s}`),
    );
  }
}

/**
 * userCentroidUniversal'in cache'li wrapper'ı.
 *
 * Cache miss durumunda crossDomain.ts'den import ederek hesaplar ve saklar.
 * crossDomain.ts'deki scope tipi "movie"|"series"|"book"|"music" iken
 * bu cache "movies"|"series"|"music"|"cross-domain" scope'larını destekler.
 * Mapping: "movies"→"movie", "series"→"series", "music"→"music", "cross-domain"→null (hesaplanamaz).
 */
export async function userCentroidUniversalCached(
  userId: string,
  scope: CentroidScope,
): Promise<UniversalDna | null> {
  const key = `${userId}:${scope}`;

  // Cache hit kontrolü
  const hit = lruGet(key);
  if (hit !== null) return hit;

  // Cache miss — crossDomain scope eşlemesi
  // "cross-domain" için doğrudan centroid hesaplanamaz; null döner
  if (scope === "cross-domain") return null;

  const crossDomainScope = scope === "movies" ? "movie" : scope === "series" ? "series" : "music";

  // Lazy import — döngüsel bağımlılığı önler
  const { userCentroidUniversal } = await import("@/lib/recommender/crossDomain");
  const fresh = await userCentroidUniversal(userId, crossDomainScope as "movie" | "series" | "music");

  if (fresh !== null) {
    lruSet(key, fresh);
  }

  return fresh;
}
