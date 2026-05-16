export interface AudioRangeFilter {
  valenceMin?: number;
  valenceMax?: number;
  energyMin?: number;
  energyMax?: number;
  tempoMin?: number;
  tempoMax?: number;
  acousticnessMin?: number;
  acousticnessMax?: number;
}

export interface AudioFeaturesLite {
  valence: number;
  energy: number;
  tempo: number;
  acousticness: number;
}

const MOOD_FILTERS: Record<string, AudioRangeFilter> = {
  sakin:    { valenceMin: 0.3, valenceMax: 0.7, energyMax: 0.5, tempoMax: 100, acousticnessMin: 0.4 },
  enerjik:  { energyMin: 0.65, tempoMin: 110, valenceMin: 0.4 },
  huzunlu:  { valenceMax: 0.45, energyMax: 0.55, acousticnessMin: 0.3 },
  odak:     { energyMin: 0.3, energyMax: 0.65, valenceMin: 0.3, valenceMax: 0.7 },
  mutlu:    { valenceMin: 0.6, energyMin: 0.45, tempoMin: 90 },
};

/** Get filter ranges for a mood label, or null if mood unknown. */
export function getMoodFilter(mood: string | undefined): AudioRangeFilter | null {
  if (!mood) return null;
  return MOOD_FILTERS[mood] ?? null;
}

/** True if features fall within the filter's ranges. Missing range bounds = no constraint. */
export function matchesMoodFilter(features: AudioFeaturesLite, filter: AudioRangeFilter): boolean {
  if (filter.valenceMin !== undefined && features.valence < filter.valenceMin) return false;
  if (filter.valenceMax !== undefined && features.valence > filter.valenceMax) return false;
  if (filter.energyMin !== undefined && features.energy < filter.energyMin) return false;
  if (filter.energyMax !== undefined && features.energy > filter.energyMax) return false;
  if (filter.tempoMin !== undefined && features.tempo < filter.tempoMin) return false;
  if (filter.tempoMax !== undefined && features.tempo > filter.tempoMax) return false;
  if (filter.acousticnessMin !== undefined && features.acousticness < filter.acousticnessMin) return false;
  if (filter.acousticnessMax !== undefined && features.acousticness > filter.acousticnessMax) return false;
  return true;
}
