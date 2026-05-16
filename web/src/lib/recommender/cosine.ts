/** Cosine similarity between two equal-length numeric vectors. Returns -1..1 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

/** Average of multiple vectors (component-wise). Empty input → []. */
export function averageVectors(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const out = new Array(dim).fill(0);
  for (const v of vectors) {
    if (v.length !== dim) continue;
    for (let i = 0; i < dim; i++) out[i] += v[i];
  }
  for (let i = 0; i < dim; i++) out[i] /= vectors.length;
  return out;
}

/** Weighted average of vectors. weights aligned with vectors array. */
export function weightedAverageVectors(vectors: number[][], weights: number[]): number[] {
  if (vectors.length === 0 || vectors.length !== weights.length) return [];
  const dim = vectors[0].length;
  const out = new Array(dim).fill(0);
  let totalWeight = 0;
  for (let i = 0; i < vectors.length; i++) {
    if (vectors[i].length !== dim) continue;
    const w = weights[i];
    totalWeight += w;
    for (let j = 0; j < dim; j++) out[j] += vectors[i][j] * w;
  }
  if (totalWeight === 0) return out;
  for (let i = 0; i < dim; i++) out[i] /= totalWeight;
  return out;
}

/** Normalize a vector to unit length (L2). Zero vector → []. */
export function normalize(v: number[]): number[] {
  let mag = 0;
  for (const x of v) mag += x * x;
  mag = Math.sqrt(mag);
  if (mag === 0) return v.map(() => 0);
  return v.map((x) => x / mag);
}
