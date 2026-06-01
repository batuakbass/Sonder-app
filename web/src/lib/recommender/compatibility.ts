/**
 * Faz 2 — Kullanıcıya dönük "Uygunluk %".
 *
 * hybridScore'un ham final değeri (0-1) tipik olarak 0.15-0.55 bandında kalır
 * (sinyaller nadiren hepsi birden maksimuma çıkar). Bunu doğrudan %'ye çevirmek
 * "%32 uygun" gibi moral bozucu sayılar üretir. Bu modül ham skoru, SIRALAMAYI
 * bozmadan (monoton artan), kullanıcı-dostu bir banda oturtur:
 *   güçlü eşleşme → %75-95, orta → %45-70, zayıf → <%40.
 *
 * Saf fonksiyon; ranking'e dokunmaz, yalnız gösterim için türetilir.
 *
 * 2026-06 kalibrasyon: ham hibrit skorlar tipik olarak 0.12-0.45 bandında kalıyor;
 * eski çapalarla bu ~%40 gibi moral bozucu sayılar üretiyordu. Keşfet zaten
 * profil kapılarını geçmiş (önerilmeye değer) öğeleri gösterdiğinden, düşük-orta
 * bandı yukarı çektik — sıralamayı bozmadan (monoton): önerilenler artık ~%55-80,
 * güçlü eşleşmeler %85+ okunuyor.
 */

// Ham skor → gösterim yüzdesi çapa noktaları (parça-doğrusal, monoton).
const ANCHORS: Array<[raw: number, pct: number]> = [
  [0.0, 25],
  [0.1, 50],
  [0.2, 62],
  [0.3, 72],
  [0.45, 82],
  [0.6, 90],
  [0.8, 96],
  [1.0, 100],
];

/** Ham hybrid final skoru (0-1) → kullanıcı-dostu uygunluk yüzdesi (0-100). */
export function compatibilityPercent(rawFinalScore: number): number {
  if (!Number.isFinite(rawFinalScore)) return 0;
  const x = Math.max(0, Math.min(1, rawFinalScore));
  for (let i = 1; i < ANCHORS.length; i++) {
    const [x0, y0] = ANCHORS[i - 1];
    const [x1, y1] = ANCHORS[i];
    if (x <= x1) {
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return Math.round(y0 + t * (y1 - y0));
    }
  }
  return 100;
}

/** Uygunluk yüzdesi → kısa Türkçe etiket. */
export function compatibilityLabel(pct: number): string {
  if (pct >= 85) return "Sana çok uygun";
  if (pct >= 70) return "Sana uygun";
  if (pct >= 50) return "Kısmen uygun";
  return "Zevkinden uzak";
}

/** Uygunluk yüzdesi → tema rengi (CSS değişkeni). */
export function compatibilityColor(pct: number): string {
  if (pct >= 70) return "var(--accent-green)";
  if (pct >= 50) return "var(--accent-orange)";
  return "var(--accent-blue)";
}
