/**
 * DNA-tabanlı uyum (arşiv + detay ekranları için).
 *
 * Keşfet kendi zengin (hybrid) skorunu kullanır; arşiv/detay ise her filmin
 * DNA'sından hesaplanan bu tutarlı skoru kullanır:
 *   - profil uyumu: filmin DNA'sı vs kullanıcının genel zevk radarı (8 eksen)
 *   - favori uyumu: filmin DNA'sı vs 4 favorinin centroid'i (belirleyici eksen ağırlıklı)
 *
 * İkisi de varsa eşit ağırlıkla birleşir. Mesafe-temelli (0 fark → %100), cosine
 * değil — ayırt edici. Saf fonksiyon; client + server kullanır.
 */

import { favoritesMatchScore } from "./favoritesMatch";

const AXES = [
  "pacing",
  "mood",
  "complexity",
  "visuality",
  "dialogueDensity",
  "narrativeLinearity",
  "emotionalIntensity",
  "realismLevel",
] as const;

const AXIS_LABELS: Record<string, string> = {
  pacing: "Tempo",
  mood: "Duygusal Pozitiflik",
  complexity: "Karmaşıklık",
  visuality: "Görsellik",
  dialogueDensity: "Diyalog Yoğunluğu",
  narrativeLinearity: "Kronoloji",
  emotionalIntensity: "Duygusal Yoğunluk",
  realismLevel: "Gerçekçilik",
};

export interface CompatAxisDiff {
  key: string;
  label: string;
  itemVal: number;
  userVal: number;
  diff: number;
}

export interface DnaCompatResult {
  /** 0-100 — profil + favori birleşik uyum. */
  score: number;
  /** En uyumlu eksenler (radar'a göre, |fark| artan). */
  aligned: CompatAxisDiff[];
  /** En farklı eksenler (radar'a göre, |fark| azalan). */
  divergent: CompatAxisDiff[];
  /** Favori centroid uyumu (0-100) — favoriler varsa. */
  favoriteScore: number | null;
  /** Profil radar uyumu (0-100) — radar varsa. */
  profileScore: number | null;
}

/** Mesafe-temelli benzerlik (eksen başına ortalama mutlak fark → 0-100). */
function distanceScore(
  film: Record<string, number>,
  baseline: Record<string, number>,
): { score: number; diffs: CompatAxisDiff[] } | null {
  const diffs: CompatAxisDiff[] = [];
  let sumAbs = 0;
  for (const ax of AXES) {
    const f = film[ax];
    const u = baseline[ax];
    if (typeof f !== "number" || isNaN(f) || typeof u !== "number" || isNaN(u)) continue;
    const d = +(f - u).toFixed(2);
    diffs.push({ key: ax, label: AXIS_LABELS[ax] ?? ax, itemVal: f, userVal: u, diff: d });
    sumAbs += Math.abs(d);
  }
  if (diffs.length < 2) return null;
  const meanAbs = sumAbs / diffs.length;
  const score = Math.max(0, Math.min(100, Math.round((1 - meanAbs / 10) * 100)));
  return { score, diffs };
}

export function computeDnaCompatibility(
  filmDna: Record<string, number> | null | undefined,
  radarAxes: Record<string, number> | null | undefined,
  favCentroid: Record<string, number> | null | undefined,
): DnaCompatResult | null {
  if (!filmDna) return null;

  const profile = radarAxes ? distanceScore(filmDna, radarAxes) : null;
  const fav = favCentroid ? favoritesMatchScore(filmDna, favCentroid) : null;

  const profileScore = profile?.score ?? null;
  const favoriteScore = fav?.score ?? null;

  // Birleşik skor: ikisi de varsa eşit ağırlık; tek varsa o; hiçbiri yoksa null.
  let score: number;
  if (profileScore != null && favoriteScore != null) {
    score = Math.round(0.5 * profileScore + 0.5 * favoriteScore);
  } else if (profileScore != null) {
    score = profileScore;
  } else if (favoriteScore != null) {
    score = favoriteScore;
  } else {
    return null;
  }

  // Eksen kırılımı radar'a göre (kullanıcının genel zevki); yoksa boş.
  const sortedByDiff = profile ? [...profile.diffs].sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff)) : [];
  const aligned = sortedByDiff.slice(0, 3);
  const divergent = [...sortedByDiff].reverse().slice(0, 2);

  return { score, aligned, divergent, favoriteScore, profileScore };
}

/** Skor → kısa Türkçe etiket. */
export function dnaCompatLabel(score: number): string {
  if (score >= 80) return "Zevkine birebir oturuyor";
  if (score >= 65) return "Güçlü uyum";
  if (score >= 50) return "Orta düzeyde uyum";
  return "Düşük uyum — yine de denemeye değer";
}
