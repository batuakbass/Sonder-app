import { cosineSimilarity } from "./cosine";

export interface MmrCandidate<T> {
  item: T;
  /** Relevance score [0, 1] — pre-computed by caller (e.g. cosine to user centroid). */
  relevance: number;
  /** Feature vector for diversity comparison against other candidates. */
  vector: number[];
}

/**
 * MMR re-ranker.
 * score(item) = λ * relevance(item) - (1-λ) * max_sim(item, alreadySelected)
 * Greedy: pick highest-scored, add to selected, recompute, repeat.
 *
 * @param candidates  Pool of candidates with relevance + vector
 * @param topK        How many to pick
 * @param lambda      Trade-off (0=pure diversity, 1=pure relevance). Default 0.7.
 */
export function mmrRerank<T>(
  candidates: MmrCandidate<T>[],
  topK: number,
  lambda = 0.7
): T[] {
  const remaining = [...candidates];
  const selected: MmrCandidate<T>[] = [];

  while (selected.length < topK && remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      let maxSim = 0;
      for (const s of selected) {
        const sim = cosineSimilarity(c.vector, s.vector);
        if (sim > maxSim) maxSim = sim;
      }
      const score = lambda * c.relevance - (1 - lambda) * maxSim;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    selected.push(remaining[bestIdx]);
    remaining.splice(bestIdx, 1);
  }

  return selected.map((s) => s.item);
}
