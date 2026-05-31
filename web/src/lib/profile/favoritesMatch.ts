/**
 * Task E (Faz 1) — Favori Uyum Puanı.
 *
 * Bir filmin/dizinin DNA'sının, kullanıcının 4 favorisinin centroid'ine ne kadar
 * uyduğunu 0-100 arası tek bir skorla verir.
 *
 * Anahtar fikir: tüm eksenler eşit değil. Kullanıcının favorilerini TANIMLAYAN
 * eksenler (nötr 5'ten en uzak olanlar — ör. yüksek duygu yoğunluğu + görsellik,
 * düşük tempo) daha çok önemlidir. Bir film bu belirleyici eksenlerde favorilere
 * yakınsa yüksek, uzaksa (ör. favoriler görselde güçlüyken film görselde zayıfsa)
 * düşük puan alır. Belirleyici olmayan (nötre yakın) eksenler skoru az etkiler.
 *
 * Saf fonksiyon — DB/AI bağımlılığı yok; hem client (DnaInsightCard) hem ileride
 * server (keşfet skorlaması) kullanır.
 */

export const FAVORITE_MATCH_AXES = [
  "pacing",
  "mood",
  "complexity",
  "visuality",
  "dialogueDensity",
  "narrativeLinearity",
  "emotionalIntensity",
  "realismLevel",
] as const;

export type FavoriteMatchAxis = (typeof FAVORITE_MATCH_AXES)[number];

// Belirleyici olmayan eksenlerin de skora az da olsa katkı vermesi için taban ağırlık.
const BASE_WEIGHT = 0.5;

export interface FavoriteMatchResult {
  /** 0-100 — favori centroid'ine ağırlıklı benzerlik. */
  score: number;
  /** Hesaba katılan ortak eksen sayısı. */
  sharedAxisCount: number;
}

/**
 * @param film     analiz edilen eserin DNA'sı (eksen → 0-10)
 * @param centroid kullanıcının favori centroid'i (eksen → 0-10)
 * @returns        en az 3 ortak eksen varsa skor; yoksa null
 */
export function favoritesMatchScore(
  film: Partial<Record<string, number>> | null | undefined,
  centroid: Partial<Record<string, number>> | null | undefined,
): FavoriteMatchResult | null {
  if (!film || !centroid) return null;

  let weightSum = 0;
  let weightedDiffSum = 0;
  let shared = 0;

  for (const ax of FAVORITE_MATCH_AXES) {
    const f = film[ax];
    const c = centroid[ax];
    if (typeof f !== "number" || isNaN(f) || typeof c !== "number" || isNaN(c)) continue;
    // Belirleyicilik ağırlığı: favori nötr 5'ten ne kadar uzaksa o kadar önemli.
    const weight = BASE_WEIGHT + Math.abs(c - 5);
    weightedDiffSum += weight * Math.abs(f - c);
    weightSum += weight;
    shared += 1;
  }

  if (shared < 3 || weightSum === 0) return null;

  const weightedMeanDiff = weightedDiffSum / weightSum; // 0-10
  const score = Math.max(0, Math.min(100, Math.round((1 - weightedMeanDiff / 10) * 100)));
  return { score, sharedAxisCount: shared };
}

/** Skora göre Türkçe etiket — UI rozetinde kullanılır. */
export function favoriteMatchLabel(score: number): string {
  if (score >= 80) return "Favorilerinle çok uyumlu";
  if (score >= 65) return "Favorilerinle uyumlu";
  if (score >= 45) return "Kısmen uyumlu";
  return "Favorilerinden uzak";
}
