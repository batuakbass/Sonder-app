import { cosineSimilarity } from "./cosine";

export interface ScoringInputs {
  /** Item's universal feature vector. */
  itemVector: number[];
  /** User's centroid vector (average of liked items). */
  userCentroid: number[] | null;
  /** Item's relevance to user's person centroid (FAZ 3) — 0-1. */
  personSignatureScore?: number;
  /** Item's cross-domain analogy score (FAZ 4) — 0-1. */
  crossDomainScore?: number;
  /** Item's CF score (FAZ 5) — 0-1. */
  cfScore?: number;
  /** Item's external API trust score (TMDB recs/Spotify recs/Last.fm) — 0-1. */
  externalScore?: number;
  /** Item's AI curation score — 0-1. */
  aiScore?: number;
  /** Number of times item exists in user history (for novelty boost). */
  historyOverlap?: number;
}

export interface ScoringWeights {
  embedding: number;
  personSignature: number;
  crossDomain: number;
  cf: number;
  external: number;
  ai: number;
  novelty: number;
}

/** Default weights from FAZ 5.3 plan. AI weight is intentionally low (10%). */
export const DEFAULT_WEIGHTS: ScoringWeights = {
  embedding: 0.25,
  personSignature: 0.20,
  crossDomain: 0.15,
  cf: 0.15,
  external: 0.10,
  ai: 0.10,
  novelty: 0.05,
};

export function score(inputs: ScoringInputs, weights: ScoringWeights = DEFAULT_WEIGHTS): number {
  const embedding = inputs.userCentroid
    ? Math.max(0, cosineSimilarity(inputs.itemVector, inputs.userCentroid))
    : 0;
  const personSignature = inputs.personSignatureScore ?? 0;
  const crossDomain = inputs.crossDomainScore ?? 0;
  const cf = inputs.cfScore ?? 0;
  const external = inputs.externalScore ?? 0;
  const ai = inputs.aiScore ?? 0;
  // Novelty: 1 if not in history, decays with overlap. 0 if in history.
  const overlap = inputs.historyOverlap ?? 0;
  const novelty = overlap === 0 ? 1 : Math.max(0, 1 - overlap * 0.3);

  return (
    weights.embedding * embedding +
    weights.personSignature * personSignature +
    weights.crossDomain * crossDomain +
    weights.cf * cf +
    weights.external * external +
    weights.ai * ai +
    weights.novelty * novelty
  );
}
