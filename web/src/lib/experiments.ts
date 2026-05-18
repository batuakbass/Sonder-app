/**
 * A/B deneyi — variant ataması (deterministik, cookie'siz, sunucu taraflı).
 * FAZ 6.5 → T12c: Variant temizliği
 *
 * ⚠️ TOXIC VARIANT'LAR KALDIRILDI:
 *   - pure_ai: person=0, cf=0, crossDomain=0 → tüm kişisel sinyalleri sıfırlıyordu
 *   - hybrid_v1: person=0, cf=0, crossDomain=0 → aynı sorun
 *
 * Aktif variant'lar:
 *   - hybrid_full: T10 rebalanced weights (kontrol grubu)
 *   - hybrid_v2_rerank: T10 weights + T11 Gemini reranking (test grubu)
 */

export type Variant = "hybrid_full" | "hybrid_v2_rerank";

/**
 * djb2 hash — string'den deterministik uint32 üretir.
 * A/B bucketing için kullanılır.
 */
function djb2(s: string): number {
  let hash = 5381;
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) + hash + s.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Kullanıcıyı bir deneye atayarak variant döndürür.
 * T12c: 50/50 split — hybrid_full (kontrol) vs hybrid_v2_rerank (test).
 */
export function assignVariant(
  userId: string,
  _experimentId = "recs_v2"
): Variant {
  const bucket = djb2(userId + ":" + _experimentId) % 100;
  // 50/50 split
  return bucket < 50 ? "hybrid_full" : "hybrid_v2_rerank";
}

/**
 * Varsayılan deney için alias.
 */
export function getCurrentVariant(userId: string): Variant {
  return assignVariant(userId);
}
