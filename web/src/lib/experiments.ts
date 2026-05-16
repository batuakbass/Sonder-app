/**
 * A/B deneyi — variant ataması (deterministik, cookie'siz, sunucu taraflı).
 * FAZ 6.5: Telemetri + A/B
 *
 * Hash algoritması: djb2 (string → uint32)
 * Bucket: hash % 100
 *   0-33  → pure_ai
 *   34-66 → hybrid_v1
 *   67-99 → hybrid_full
 */

export type Variant = "pure_ai" | "hybrid_v1" | "hybrid_full";

/**
 * djb2 hash — string'den deterministik uint32 üretir.
 * Negatif sayıya karşı Math.abs ile guard eklendi.
 */
function djb2(s: string): number {
  let hash = 5381;
  for (let i = 0; i < s.length; i++) {
    // (hash << 5) + hash = hash * 33
    hash = ((hash << 5) + hash + s.charCodeAt(i)) >>> 0; // unsigned 32-bit
  }
  return hash;
}

/**
 * Kullanıcıyı bir deneye (experimentId) atayarak variant döndürür.
 * Aynı userId + experimentId kombinasyonu her zaman aynı variant'ı verir.
 */
export function assignVariant(
  userId: string,
  experimentId = "recs_v1"
): Variant {
  const seed = `${userId}:${experimentId}`;
  const bucket = djb2(seed) % 100;

  if (bucket <= 33) return "pure_ai";
  if (bucket <= 66) return "hybrid_v1";
  return "hybrid_full";
}

/**
 * Varsayılan deney (recs_v1) için alias.
 */
export function getCurrentVariant(userId: string): Variant {
  return assignVariant(userId);
}
