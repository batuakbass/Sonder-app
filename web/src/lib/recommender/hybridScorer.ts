/**
 * FAZ 5.3 — Hybrid relevance scorer.
 *
 * Bir candidate item için tüm sinyalleri formül üzerinden harmanlar.
 *
 * Plan formülü (kullanıcı dengelemeye karar verebilir):
 *   finalScore = 0.25 * embedding_similarity(item, user_centroid)
 *              + 0.20 * person_signature_similarity
 *              + 0.15 * cross_domain_signal
 *              + 0.15 * cf_score
 *              + 0.10 * external_api_score
 *              + 0.10 * ai_curation_score
 *              + 0.05 * novelty_boost
 *
 * Tüm sinyaller 0-1 normalize. Default 0 (sinyal yoksa katkı yok ama oran düşmez —
 * yine de relatif sıralama anlamlı).
 *
 * Eğer hiçbir sinyal yoksa 0 döner.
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
}

export interface HybridScoreWeights {
  embedding: number;
  person: number;
  crossDomain: number;
  cf: number;
  external: number;
  ai: number;
  novelty: number;
}

export const DEFAULT_WEIGHTS: HybridScoreWeights = {
  embedding: 0.25,
  person: 0.20,
  crossDomain: 0.15,
  cf: 0.15,
  external: 0.10,
  ai: 0.10,
  novelty: 0.05,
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
    weights.novelty * clamp01(input.novelty);

  return Math.max(0, Math.min(1, sum));
}

/** Skorun komponent bazlı dökümünü döner (debugging / admin / telemetri). */
export function hybridScoreBreakdown(
  input: HybridScoreInput,
  weights: HybridScoreWeights = DEFAULT_WEIGHTS,
): { final: number; components: Record<keyof HybridScoreWeights, number> } {
  const embSim = cosineNorm(input.candidateEmbedding, input.userCentroid);
  const components: Record<keyof HybridScoreWeights, number> = {
    embedding: weights.embedding * embSim,
    person: weights.person * clamp01(input.personSignatureSim),
    crossDomain: weights.crossDomain * clamp01(input.crossDomainSignal),
    cf: weights.cf * clamp01(input.cfScore),
    external: weights.external * clamp01(input.externalScore),
    ai: weights.ai * clamp01(input.aiCurationScore),
    novelty: weights.novelty * clamp01(input.novelty),
  };
  const final = Object.values(components).reduce((a, b) => a + b, 0);
  return { final: Math.max(0, Math.min(1, final)), components };
}

/**
 * Variant başına ağırlık paketi (FAZ 6.5 A/B ile entegre).
 * - pure_ai: sadece AI sinyali baskın
 * - hybrid_v1: AI + external + embedding
 * - hybrid_full: tüm sinyaller (default)
 */
export const WEIGHTS_BY_VARIANT: Record<string, HybridScoreWeights> = {
  pure_ai: {
    embedding: 0, person: 0, crossDomain: 0, cf: 0,
    external: 0.10, ai: 0.85, novelty: 0.05,
  },
  hybrid_v1: {
    embedding: 0.30, person: 0, crossDomain: 0, cf: 0,
    external: 0.20, ai: 0.40, novelty: 0.10,
  },
  hybrid_full: DEFAULT_WEIGHTS,
};
