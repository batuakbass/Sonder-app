/**
 * A/B deneyi — variant ataması (deterministik, cookie'siz, sunucu taraflı).
 * FAZ 6.5: Telemetri + A/B
 *
 * NOT (2026-05): A/B rollout şu an devre dışı — tüm kullanıcılar `hybrid_full`
 * aldığı için person/cf/crossDomain sinyalleri her zaman aktif. Önceki bucketing
 * (1/3 pure_ai, 1/3 hybrid_v1) bu sinyallerin weight'i 0 olduğundan kullanıcının
 * library/affinity verilerinin öneriye yansımamasına yol açıyordu. A/B'yi
 * yeniden açmak için aşağıdaki djb2 bucketing'i geri al, ama önce hybrid_v1
 * ağırlıklarını gözden geçir (hybridScorer.ts WEIGHTS_BY_VARIANT).
 */

export type Variant = "pure_ai" | "hybrid_v1" | "hybrid_full";

/**
 * djb2 hash — string'den deterministik uint32 üretir.
 * (A/B kapalıyken kullanılmıyor; ileride lazım olur diye saklandı.)
 */
function djb2(s: string): number {
  let hash = 5381;
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) + hash + s.charCodeAt(i)) >>> 0;
  }
  return hash;
}
// referans kullanılmadığında lint kapalı tutsun
void djb2;

/**
 * Kullanıcıyı bir deneye atayarak variant döndürür.
 * Şu an A/B kapalı: herkese `hybrid_full`. Parametreler imza uyumu için tutuldu.
 */
export function assignVariant(
  _userId: string,
  _experimentId = "recs_v1"
): Variant {
  return "hybrid_full";
}

/**
 * Varsayılan deney (recs_v1) için alias.
 */
export function getCurrentVariant(userId: string): Variant {
  return assignVariant(userId);
}
