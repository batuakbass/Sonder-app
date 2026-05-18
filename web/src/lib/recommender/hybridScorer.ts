/**
 * FAZ 5.3 — Hybrid relevance scorer.
 *
 * Bir candidate item için tüm sinyalleri formül üzerinden harmanlar.
 *
 * Plan formülü (W19: decadeMatch eklendi, diğer ağırlıklar orantılı düşürüldü):
 *   finalScore = 0.22 * embedding_similarity(item, user_centroid)
 *              + 0.18 * person_signature_similarity
 *              + 0.14 * cross_domain_signal
 *              + 0.14 * cf_score
 *              + 0.09 * external_api_score
 *              + 0.09 * ai_curation_score
 *              + 0.04 * novelty_boost
 *              + 0.10 * decade_match   // W19: decadeMatch added (weight 0.10). Other weights proportionally reduced.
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

  /** W19: Kullanıcının decade dağılımından gelen eğilim skoru (0-1). 0.5 = nötr. */
  decadeMatch?: number;
}

export interface HybridScoreWeights {
  embedding: number;
  person: number;
  crossDomain: number;
  cf: number;
  external: number;
  ai: number;
  novelty: number;
  // W19: decadeMatch added (weight 0.10). Other weights proportionally reduced.
  decadeMatch: number;
}

// 2026-05 rebalance: kullanıcı-verisi-tabanlı 4 candidate kaynağı eklendiği için
// person + cf + crossDomain ağırlıkları kümülatif olarak %52'ye çıkarıldı (önceden %46).
// Bu sayede aday havuzunun büyük kısmı bu sinyallerden geldiği için "rich match"
// adaylar üst sıralara çıkar. Embedding hâlâ ikinci en güçlü sinyal (DNA cosine).
// Sum: 0.18+0.22+0.12+0.18+0.07+0.10+0.03+0.10 = 1.00
export const DEFAULT_WEIGHTS: HybridScoreWeights = {
  embedding: 0.18,    // ↓ from 0.22 (DNA cosine — hâlâ güçlü)
  person: 0.22,       // ↑ from 0.18 (en güçlü kullanıcı sinyali)
  crossDomain: 0.12,  // ↓ from 0.14 (embedding fallback'le birlikte stabil)
  cf: 0.18,           // ↑ from 0.14 (item-item CF rating-weighted)
  external: 0.07,     // ↓ from 0.09 (TMDB popularity ikincil)
  ai: 0.10,           // ↑ from 0.09 (AI'nin payını koru)
  novelty: 0.03,      // ↓ from 0.04 (anti-rep zaten 30 gün exclude ediyor)
  decadeMatch: 0.10,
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
    (weights.decadeMatch ?? 0) * clamp01(input.decadeMatch ?? 0.5);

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
    decadeMatch: (weights.decadeMatch ?? 0) * clamp01(input.decadeMatch ?? 0.5),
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
    external: 0.10, ai: 0.80, novelty: 0.05, decadeMatch: 0.05,
  },
  hybrid_v1: {
    embedding: 0.27, person: 0, crossDomain: 0, cf: 0,
    external: 0.18, ai: 0.36, novelty: 0.09, decadeMatch: 0.10,
  },
  hybrid_full: DEFAULT_WEIGHTS,
};
