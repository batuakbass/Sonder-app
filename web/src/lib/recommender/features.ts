export interface ItemFeatureVector {
  /** Stable item ID (for dedup). */
  id: string;
  /** Numeric vector (always normalized to length 6 for cross-domain compatibility). */
  vector: number[];
}

/**
 * 6-dim universal feature space:
 * [mood, complexity, intensity, pacing, realism, narrative_density]
 * All values [0, 1] (normalized from 0-10 scale).
 */
export const UNIVERSAL_DIMS = ["mood", "complexity", "intensity", "pacing", "realism", "narrative_density"] as const;

/** Movie/series DNA → universal vector. */
export function dnaToVector(dna: {
  pacing?: number;
  mood?: number;
  complexity?: number;
  visuality?: number;
}): number[] {
  // Map domain DNA to universal dims. Heuristic mapping (FAZ 4 will refine).
  const norm = (v: number | undefined) => Math.max(0, Math.min(1, (v ?? 5) / 10));
  const mood = norm(dna.mood);
  const complexity = norm(dna.complexity);
  const intensity = norm(dna.visuality); // visuality ~ intensity proxy
  const pacing = norm(dna.pacing);
  const realism = 0.5; // unknown for movies — neutral
  const narrative_density = norm(dna.complexity); // proxy
  return [mood, complexity, intensity, pacing, realism, narrative_density];
}

/** Spotify audio features → universal vector. */
export function audioToVector(audio: {
  valence?: number;     // 0-1
  energy?: number;      // 0-1
  tempo?: number;       // BPM
  acousticness?: number; // 0-1
}): number[] {
  const mood = Math.max(0, Math.min(1, audio.valence ?? 0.5));
  const intensity = Math.max(0, Math.min(1, audio.energy ?? 0.5));
  const pacing = Math.max(0, Math.min(1, ((audio.tempo ?? 100) - 60) / 120)); // 60-180 BPM → 0-1
  const realism = Math.max(0, Math.min(1, audio.acousticness ?? 0.5));
  const complexity = 0.5; // unknown for audio — neutral
  const narrative_density = 0.5;
  return [mood, complexity, intensity, pacing, realism, narrative_density];
}

/** Average tag-based feature vector (uses tag co-occurrence heuristic). Placeholder for FAZ 5. */
export function tagsToVector(tags: string[]): number[] {
  // FAZ 5 placeholder — will use embedding lookup
  return new Array(6).fill(0.5);
}
