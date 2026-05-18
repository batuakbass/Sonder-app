/**
 * TASK 5 — Temporal Affinity Decay (Query-Time Inline).
 *
 * Son izleme/puanlama tarihine göre ağırlık faktörü döndürür.
 * Yeni puanlamalar daha yüksek ağırlık alır — kullanıcının "güncel zevki"
 * ön plana çıkar, ama eski veriler de korunur (0.6x ≠ 0).
 *
 * ⚠️ Bu fonksiyon QUERY-TIME inline'dır — DB'ye hiçbir şey yazmaz.
 * Inngest batch job olarak kullanılmamalıdır (orijinal skorları bozar).
 *
 * Kullanım alanları:
 *   - cf.ts: ratingNorm çarpımına temporal eklenir
 *   - personSignature.ts: ratingWeight yanına combinedWeight
 *   - genreAffinity.ts: genre affinity hesaplamasına katılır
 *   - userTasteProfile.ts: ratings sıralamasına katkı
 */

/**
 * Puanlama/ekleme tarihine göre temporal decay ağırlığı.
 *
 * @param ratedAt - Puanlama veya ekleme tarihi (ISO string veya Date)
 * @returns Ağırlık çarpanı:
 *   - Son 90 gün: 1.2 (taze tercih)
 *   - 90–365 gün: 1.0 (normal)
 *   - 1–2 yıl: 0.7 (hafif eskimiş)
 *   - 2+ yıl: 0.5 (eskimiş ama hâlâ geçerli)
 */
export function temporalWeight(ratedAt: string | Date | null | undefined): number {
  if (!ratedAt) return 1.0; // timestamp yoksa nötr

  const ts = typeof ratedAt === "string" ? new Date(ratedAt).getTime() : ratedAt.getTime();
  if (isNaN(ts)) return 1.0;

  const daysSince = (Date.now() - ts) / 86_400_000;

  if (daysSince < 0) return 1.2;    // gelecek tarih — muhtemelen hata, taze say
  if (daysSince < 90) return 1.2;   // Son 3 ay: taze tercih
  if (daysSince < 365) return 1.0;  // 3-12 ay: normal
  if (daysSince < 730) return 0.7;  // 1-2 yıl: hafif eskimiş
  return 0.5;                        // 2+ yıl: eskimiş ama hâlâ geçerli
}

/**
 * Rating weight × temporal weight = combined weight.
 * personSignature ve genreAffinity hesaplamalarında kullanılır.
 *
 * @param rating - Kullanıcı puanı (1-10)
 * @param ratedAt - Puanlama tarihi
 * @returns Birleşik ağırlık
 */
export function combinedWeight(rating: number | undefined, ratedAt: string | Date | null | undefined): number {
  const rw = ratingWeight(rating);
  const tw = temporalWeight(ratedAt);
  return rw * tw;
}

/**
 * Rating-based weight — mevcut sistemle uyumlu (personSignature.ts:90 kopyası).
 * Burada merkezi tanım, diğer modüller buradan import eder.
 */
function ratingWeight(rating?: number): number {
  if (!rating) return 1;
  if (rating >= 9) return 4;
  if (rating >= 8) return 3;
  if (rating >= 7) return 2;
  if (rating >= 6) return 1.5;
  return 1;
}
