/**
 * Hybrid relevance scorer — v2 (Recommendation Overhaul Plan T10).
 *
 * 11 sinyal (8 additive + 3 multiplicative):
 *   finalScore = (sum of 11 weighted signals) × negativePenalty × quality × streaming
 *
 * v2 yenilikler:
 *   - genreMatch (0.10): T3 genre affinity eşleşmesi
 *   - customList (0.08): T6 high-trust liste kişi eşleşmesi
 *   - tagOverlap (0.05): T6 DNA tag Jaccard benzerliği (ratingPattern yerine)
 *   - negativePenalty: multiplicative 0.5-1.0 (negatif profil cezası)
 *   - hybrid_v1 toxic variant kaldırıldı (person/cf/crossDomain=0 idi)
 *
 * Tüm sinyaller 0-1 normalize. Default 0.
 */

import { cosineSimilarity } from "./cosine";

export interface HybridScoreInput {
  /** Item embedding (768-dim) ile user_centroid arasındaki cosine. -1..1 → 0..1 normalize. */
  candidateEmbedding?: number[];
  userCentroid?: number[];

  /** FAZ 3 — person signature cosine (0-1). */
  personSignatureSim?: number;

  /** FAZ 4 — cross-domain universal similarity (0-1). */
  crossDomainSignal?: number;

  /** FAZ 5.2 — item-item CF (0-1). */
  cfScore?: number;

  /** Spotify/TMDB/Last.fm pop/rating'den derlenmiş external skor (0-1). */
  externalScore?: number;

  /** AI küratörün önerdiği sıraya göre confidence (0-1, 1 = en önce). */
  aiCurationScore?: number;

  /** User'ın history'sinden uzaklık (0-1). 1 = tamamen yeni domain/tag. */
  novelty?: number;

  /** Kullanıcının decade dağılımından gelen eğilim skoru (0-1). 0.5 = nötr. */
  decadeMatch?: number;

  /** T3: Genre affinity eşleşme skoru (0-1). */
  genreMatch?: number;

  /** T6: Custom list high-trust kişi eşleşmesi (0 veya 1). */
  customListMatch?: number;

  /** T6: DNA tag Jaccard overlap (0-1). ratingPattern yerine. @deprecated themeMatch ile yer değişti (2026-05). */
  tagOverlap?: number;

  /** 2026-05: Kanonik tag frequency-weighted recall (0-1). item_themes + userCanonicalTagFrequency. */
  themeMatch?: number;

  /** Faz 2 (2026-06): Kullanıcının 4 favorisinin DNA centroid'ine yakınlık (0-1). */
  favoritesMatch?: number;

  /** T2: Negative profile penalty multiplier (0.5-1.0). 1.0 = ceza yok. */
  negativePenalty?: number;
}

export interface HybridScoreWeights {
  embedding: number;
  person: number;
  crossDomain: number;
  cf: number;
  external: number;
  ai: number;
  novelty: number;
  decadeMatch: number;
  /** T10 yeni sinyaller */
  genreMatch: number;
  customList: number;
  tagOverlap: number;
  /** 2026-05: themeMatch kanonik tag frequency-weighted recall. */
  themeMatch: number;
  /** Faz 2: favori centroid yakınlığı. */
  favoritesMatch: number;
}

// 2026-05 rebalance: Anahtar kelime mimarisi için ağırlıklar yeniden dengelendi.
// themeMatch eklendi (0.13), tagOverlap deprecated edildi (0.00). ai 0.05 → 0.07.
// embedding 0.15 → 0.11 (DNA themes themeMatch'e gidiyor, embedding ile çakışmasın).
// cf 0.15 → 0.13, decadeMatch 0.08 → 0.07, genreMatch 0.10 → 0.09 hafif düşüş.
// Sum: 0.11+0.20+0.07+0.13+0.03+0.07+0.02+0.07+0.09+0.08+0.00+0.13 = 1.00
// Faz 2 (2026-06) rebalance: favoritesMatch (0.12) eklendi. Favori centroid DNA ile
// kavramsal örtüştüğü için pay esas olarak embedding/themeMatch/cf'ten alındı; person
// (0.20) korundu. Sum: 0.08+0.20+0.05+0.11+0.02+0.07+0.01+0.07+0.09+0.08+0.00+0.10+0.12 = 1.00
export const DEFAULT_WEIGHTS: HybridScoreWeights = {
  embedding: 0.08,     // genel DNA cosine — favoritesMatch ile çakışmasın, düşürüldü
  person: 0.20,        // en güçlü kullanıcı sinyali (favori oyuncu/yönetmen) — korundu
  crossDomain: 0.05,   // çapraz domain komşuluk
  cf: 0.11,            // item-item CF rating-weighted
  external: 0.02,      // TMDB popularity — kişisiz
  ai: 0.07,            // Gemini reranker payı
  novelty: 0.01,       // anti-rep zaten 60 gün exclude ediyor
  decadeMatch: 0.07,   // decade eşleşmesi
  genreMatch: 0.09,    // T3 genre affinity eşleşmesi
  customList: 0.08,    // T6 high-trust liste kişi eşleşmesi
  tagOverlap: 0.00,    // @deprecated — themeMatch yerini aldı (input shape korunur)
  themeMatch: 0.10,    // kanonik tag frequency-weighted recall (item_themes)
  favoritesMatch: 0.12, // Faz 2 — 4 favorinin DNA centroid'ine yakınlık
};

/** Cosine (-1..1) → similarity (0..1). */
function cosineNorm(a?: number[], b?: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0) return 0;
  if (a.length !== b.length) return 0;
  const c = cosineSimilarity(a, b);
  return Math.max(0, Math.min(1, (c + 1) / 2));
}

function clamp01(x: number | undefined): number {
  if (typeof x !== "number" || Number.isNaN(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

/**
 * W19: Decade match score helper.
 * User'ın decade dağılımından (Record<"1970s"|..., number>) bu item'ın decade'ini arar.
 * Dağılım normalize edilmiş (0-1 aralığı) bekler. Sinyal yoksa 0.5 (nötr) döner.
 */
export function decadeMatchScore(
  itemYear: number | null | undefined,
  userDecadeDist: Record<string, number> | null | undefined,
): number {
  if (!itemYear || !userDecadeDist) return 0.5;
  const decade = `${Math.floor(itemYear / 10) * 10}s`;
  const raw = userDecadeDist[decade];
  return raw !== undefined ? Math.max(0, Math.min(1, raw)) : 0;
}

/**
 * Final 0-1 skoru.
 * Custom weight kullanmak isterse override edebilir.
 */
export function hybridScore(
  input: HybridScoreInput,
  weights: HybridScoreWeights = DEFAULT_WEIGHTS,
): number {
  const embSim = cosineNorm(input.candidateEmbedding, input.userCentroid);

  const sum =
    weights.embedding * embSim +
    weights.person * clamp01(input.personSignatureSim) +
    weights.crossDomain * clamp01(input.crossDomainSignal) +
    weights.cf * clamp01(input.cfScore) +
    weights.external * clamp01(input.externalScore) +
    weights.ai * clamp01(input.aiCurationScore) +
    weights.novelty * clamp01(input.novelty) +
    (weights.decadeMatch ?? 0) * clamp01(input.decadeMatch ?? 0.5) +
    (weights.genreMatch ?? 0) * clamp01(input.genreMatch) +
    (weights.customList ?? 0) * clamp01(input.customListMatch) +
    (weights.tagOverlap ?? 0) * clamp01(input.tagOverlap) +
    (weights.themeMatch ?? 0) * clamp01(input.themeMatch) +
    (weights.favoritesMatch ?? 0) * clamp01(input.favoritesMatch);

  // T2: Negative profile multiplicative penalty (0.5-1.0)
  const negativePenalty = clamp01(input.negativePenalty ?? 1.0) * 0.5 + 0.5;
  
  // W19: Decade Penalty — eğer decadeMatch skoru çok düşükse (< 0.1), o onylları hiç izlemiyor demektir.
  // Bu durumda sert bir ceza uygulayarak listeye sızmasını engelle.
  const rawDecade = input.decadeMatch ?? 0.5;
  const decadePenalty = rawDecade < 0.1 ? 0.3 : 1.0; // %70 ceza!
  
  // W19: Decade Bonus — Kullanıcının en çok izlediği on-yıla (ör. 2010s) ufak bir ödül çarpanı (%15)
  const decadeBonus = rawDecade > 0.8 ? 1.15 : 1.0;

  return Math.max(0, Math.min(1, sum * negativePenalty * decadePenalty * decadeBonus));
}

/** Skorun komponent bazlı dökümünü döner (debugging / admin / telemetri). */
export function hybridScoreBreakdown(
  input: HybridScoreInput,
  weights: HybridScoreWeights = DEFAULT_WEIGHTS,
): { final: number; components: Record<keyof HybridScoreWeights, number>; negativePenalty: number } {
  const embSim = cosineNorm(input.candidateEmbedding, input.userCentroid);
  const components: Record<keyof HybridScoreWeights, number> = {
    embedding: weights.embedding * embSim,
    person: weights.person * clamp01(input.personSignatureSim),
    crossDomain: weights.crossDomain * clamp01(input.crossDomainSignal),
    cf: weights.cf * clamp01(input.cfScore),
    external: weights.external * clamp01(input.externalScore),
    ai: weights.ai * clamp01(input.aiCurationScore),
    novelty: weights.novelty * clamp01(input.novelty),
    decadeMatch: (weights.decadeMatch ?? 0) * clamp01(input.decadeMatch ?? 0.5),
    genreMatch: (weights.genreMatch ?? 0) * clamp01(input.genreMatch),
    customList: (weights.customList ?? 0) * clamp01(input.customListMatch),
    tagOverlap: (weights.tagOverlap ?? 0) * clamp01(input.tagOverlap),
    themeMatch: (weights.themeMatch ?? 0) * clamp01(input.themeMatch),
    favoritesMatch: (weights.favoritesMatch ?? 0) * clamp01(input.favoritesMatch),
  };
  const rawSum = Object.values(components).reduce((a, b) => a + b, 0);
  const negativePenalty = clamp01(input.negativePenalty ?? 1.0) * 0.5 + 0.5;
  const rawDecade = input.decadeMatch ?? 0.5;
  const decadePenalty = rawDecade < 0.1 ? 0.3 : 1.0;
  const decadeBonus = rawDecade > 0.8 ? 1.15 : 1.0;
  
  return { 
    final: Math.max(0, Math.min(1, rawSum * negativePenalty * decadePenalty * decadeBonus)), 
    components, 
    negativePenalty: negativePenalty * decadePenalty * decadeBonus // debug için hepsini çarparak dönebiliriz 
  };
}

/**
 * Variant başına ağırlık paketi (T12c A/B ile entegre).
 *
 * ⚠️ hybrid_v1 KALDIRILDI — person/cf/crossDomain=0 ağırlıkları tüm kişisel
 * sinyalleri devre dışı bırakıyordu (bkz: project_discover_signal_fixes_2026-05).
 *
 * Aktif variant'lar:
 *   - hybrid_full: T10 rebalanced weights (default)
 *   - hybrid_v2_rerank: T10 weights + T11 Gemini reranking aktif
 */
export const WEIGHTS_BY_VARIANT: Record<string, HybridScoreWeights> = {
  hybrid_full: DEFAULT_WEIGHTS,
  hybrid_v2_rerank: DEFAULT_WEIGHTS, // aynı weights, reranking farkı route.ts'de uygulanır
};
