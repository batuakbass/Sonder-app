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

  /** T6: DNA tag Jaccard overlap (0-1). ratingPattern yerine. */
  tagOverlap?: number;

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
}

// T10 rebalance: 11 sinyal, toplam 1.00.
// genreMatch, customList, tagOverlap eklendi. External ve AI düşürüldü.
// negativePenalty ayrı multiplicative (final × 0.5-1.0).
// Sum: 0.15+0.20+0.08+0.15+0.04+0.05+0.02+0.08+0.10+0.08+0.05 = 1.00
export const DEFAULT_WEIGHTS: HybridScoreWeights = {
  embedding: 0.15,     // DNA cosine
  person: 0.20,        // en güçlü kullanıcı sinyali
  crossDomain: 0.08,   // çapraz domain komşuluk
  cf: 0.15,            // item-item CF rating-weighted
  external: 0.04,      // TMDB popularity (düşürüldü — kişisiz)
  ai: 0.05,            // Gemini artık 2x çağrılıyor, ilk-call ağırlığı düşürüldü
  novelty: 0.02,       // anti-rep zaten 60 gün exclude ediyor
  decadeMatch: 0.08,   // decade eşleşmesi
  genreMatch: 0.10,    // T3 genre affinity eşleşmesi (yeni)
  customList: 0.08,    // T6 high-trust liste kişi eşleşmesi (yeni)
  tagOverlap: 0.05,    // T6 DNA tag Jaccard (yeni — ratingPattern yerine)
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
    (weights.tagOverlap ?? 0) * clamp01(input.tagOverlap);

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
