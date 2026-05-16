// AcousticBrainz API wrapper — free, no key. Service shut down in 2022 but
// static endpoints still respond. 404 is expected; callers fall back to Spotify
// audio-features. All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";

const BASE = "https://acousticbrainz.org/api/v1";

const HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

export interface AbHighLevel {
  mbid: string;
  danceability: number;
  moodHappy: number;
  moodSad: number;
  moodAggressive: number;
  moodRelaxed: number;
  acoustic: number;
  tonalKey?: string;
}

export interface AbLowLevel {
  mbid: string;
  bpm: number;
  loudness: number;
  averageEnergy?: number;
}

// --- internal helpers ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function probability(section: unknown, positiveLabel: string): number {
  if (!isRecord(section)) return 0;
  const all = section["all"];
  if (!isRecord(all)) return 0;
  const val = all[positiveLabel];
  return typeof val === "number" ? val : 0;
}

// GET /{mbid}/high-level — mood/genre probabilities
export async function getAbHighLevel(mbid: string): Promise<AbHighLevel | null> {
  if (isOpen('acousticbrainz')) return null;
  try {
    const ok = await acquireSlot("acousticbrainz", 3000);
    if (!ok) return null;
    const url = `${BASE}/${encodeURIComponent(mbid)}/high-level`;
    const res = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    } as RequestInit);

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) {
        recordFailure('acousticbrainz');
      }
      return null;
    }

    const data: unknown = await res.json();
    if (!isRecord(data)) {
      recordSuccess('acousticbrainz');
      return null;
    }

    const hl = data["highlevel"];
    if (!isRecord(hl)) {
      recordSuccess('acousticbrainz');
      return null;
    }

    const tonalAtonal = hl["tonal_atonal"];
    let tonalKey: string | undefined;
    if (isRecord(tonalAtonal) && isRecord(tonalAtonal["all"])) {
      const allTonal = tonalAtonal["all"] as Record<string, unknown>;
      // pick whichever label has the higher probability
      const tonalProb = typeof allTonal["tonal"] === "number" ? allTonal["tonal"] : 0;
      const atonalProb = typeof allTonal["atonal"] === "number" ? allTonal["atonal"] : 0;
      tonalKey = tonalProb >= atonalProb ? "tonal" : "atonal";
    }

    recordSuccess('acousticbrainz');
    return {
      mbid,
      danceability: probability(hl["danceability"], "danceable"),
      moodHappy: probability(hl["mood_happy"], "happy"),
      moodSad: probability(hl["mood_sad"], "sad"),
      moodAggressive: probability(hl["mood_aggressive"], "aggressive"),
      moodRelaxed: probability(hl["mood_relaxed"], "relaxed"),
      acoustic: probability(hl["mood_acoustic"], "acoustic"),
      tonalKey,
    };
  } catch {
    recordFailure('acousticbrainz');
    return null;
  }
}

// GET /{mbid}/low-level — tempo, key, technical descriptors
export async function getAbLowLevel(mbid: string): Promise<AbLowLevel | null> {
  if (isOpen('acousticbrainz')) return null;
  try {
    const ok = await acquireSlot("acousticbrainz", 3000);
    if (!ok) return null;
    const url = `${BASE}/${encodeURIComponent(mbid)}/low-level`;
    const res = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    } as RequestInit);

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) {
        recordFailure('acousticbrainz');
      }
      return null;
    }

    const data: unknown = await res.json();
    if (!isRecord(data)) {
      recordSuccess('acousticbrainz');
      return null;
    }

    const rhythm = data["rhythm"];
    const lowlevel = data["lowlevel"];

    const bpmRaw = isRecord(rhythm) ? rhythm["bpm"] : undefined;
    const loudnessRaw = isRecord(lowlevel) ? lowlevel["average_loudness"] : undefined;

    const bpm = typeof bpmRaw === "number" ? bpmRaw : 0;
    const loudness = typeof loudnessRaw === "number" ? loudnessRaw : 0;

    // energy is not a standard AB low-level field but include if present
    const energyRaw = isRecord(lowlevel) ? lowlevel["average_energy"] : undefined;
    const averageEnergy = typeof energyRaw === "number" ? energyRaw : undefined;

    recordSuccess('acousticbrainz');
    return {
      mbid,
      bpm,
      loudness,
      averageEnergy,
    };
  } catch {
    recordFailure('acousticbrainz');
    return null;
  }
}
