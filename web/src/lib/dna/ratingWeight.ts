/**
 * DNA rating ağırlığı — TEK KAYNAK.
 *
 * Bir filmin/dizinin kullanıcı DNA profiline katkısı, kullanıcının verdiği
 * puanla orantılıdır. Daha yüksek puanlı eserler profili daha güçlü şekillendirir.
 *
 * Bu eğri DAHA ÖNCE üç ayrı yerde (useMovieStore, useSeriesStore, personSignature)
 * basamaklı; aggregate.ts'de ise LİNEER tanımlıydı. Tutarsızlık, "profil her
 * istekte değişiyor" güvensizliğine yol açıyordu. Artık dört yol da bu eğriyi
 * kullanır → deterministik, tutarlı profil.
 *
 * Eğri monoton ve basamaklı (yorumlanabilir). 10 ile 9 artık ayrışıyor
 * (eski basamaklı eğride ikisi de 4'tü → 10/10 film 9/10 ile aynı sayılıyordu).
 *
 *   10 → 5.0   (mutlak favori — en güçlü etki)
 *    9 → 4.0
 *    8 → 3.0
 *    7 → 2.0
 *    6 → 1.5   (eşik: profil/imza hesabına giren minimum)
 *   <6 → 1.0   (çağıranlar genelde 6 altını filtreler; güvenli varsayılan)
 */
export function dnaRatingWeight(rating?: number | null): number {
  if (rating == null) return 1;
  if (rating >= 10) return 5;
  if (rating >= 9) return 4;
  if (rating >= 8) return 3;
  if (rating >= 7) return 2;
  if (rating >= 6) return 1.5;
  return 1;
}
