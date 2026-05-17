// audioFeaturesUnified.ts — Wave 12 AcousticBrainz B-plan fallback chain
//
// Chain (sırayla):
//   1. Spotify batch audio-features (accessToken gerekli)
//   2. MusicBrainz recording MBID lookup (opts.mbid yoksa)
//   3. AcousticBrainz high-level + low-level → unified mapping
//   4. null (her iki kaynak da başarısız)
//
// Hiçbir zaman throw etmez — tüm hatalar try/catch ile yutulur.

import { getSpotifyAudioFeatures } from "./spotify";
import { getAbHighLevel, getAbLowLevel } from "./acousticbrainz";
import { validateSchema, recordDrift, getDriftRate } from "./schemaDrift";
import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";

export interface UnifiedAudioFeatures {
  trackId: string;
  valence: number;       // 0-1
  energy: number;        // 0-1
  tempo: number;         // bpm
  danceability: number;  // 0-1
  acousticness: number;  // 0-1
  source: "spotify" | "acousticbrainz" | "none";
}

// --- Spotify schema expectation (for drift detection) ---
const SPOTIFY_DRIFT_EXPECTATION = {
  source: "spotify-audio-features-unified",
  requiredKeys: ["valence", "energy", "tempo", "danceability", "acousticness"],
  optionalKeys: ["id", "speechiness", "loudness", "instrumentalness", "mode",
    "key", "time_signature", "liveness", "duration_ms"],
} as const;

// --- MB recording search helper (searchMbRecording not in musicbrainz.ts) ---
const MB_BASE = "https://musicbrainz.org/ws/2";
const MB_HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

async function searchMbRecording(title: string, artist: string): Promise<string | null> {
  if (isOpen("musicbrainz")) return null;
  try {
    const ok = await acquireSlot("musicbrainz", 5000);
    if (!ok) return null;

    const query = `recording:"${encodeURIComponent(title)}" AND artist:"${encodeURIComponent(artist)}"`;
    const url = `${MB_BASE}/recording?query=${query}&limit=1&fmt=json`;

    const res = await fetch(url, {
      headers: MB_HEADERS,
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    } as RequestInit);

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) recordFailure("musicbrainz");
      return null;
    }

    const data: unknown = await res.json();
    if (typeof data !== "object" || data === null) {
      recordSuccess("musicbrainz");
      return null;
    }

    const recordings = (data as Record<string, unknown>)["recordings"];
    if (!Array.isArray(recordings) || recordings.length === 0) {
      recordSuccess("musicbrainz");
      return null;
    }

    const first = recordings[0];
    if (typeof first !== "object" || first === null) {
      recordSuccess("musicbrainz");
      return null;
    }

    const mbid = (first as Record<string, unknown>)["id"];
    recordSuccess("musicbrainz");
    return typeof mbid === "string" ? mbid : null;
  } catch {
    recordFailure("musicbrainz");
    return null;
  }
}

// --- Clamp helper ---
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// --- AB → UnifiedAudioFeatures mapping ---
// AbHighLevel fields: mbid, danceability, moodHappy, moodSad, moodAggressive, moodRelaxed, acoustic
// AbLowLevel fields: mbid, bpm, loudness, averageEnergy
async function mapAbToUnified(
  trackId: string,
  mbid: string
): Promise<UnifiedAudioFeatures | null> {
  const [hl, ll] = await Promise.all([
    getAbHighLevel(mbid),
    getAbLowLevel(mbid),
  ]);

  if (!hl) return null;

  // Minimum required keys check — AB must have danceability + moodHappy + moodSad
  const hlPayload: Record<string, unknown> = {
    mbid: hl.mbid,
    danceability: hl.danceability,
    moodHappy: hl.moodHappy,
    moodSad: hl.moodSad,
  };

  const driftReport = validateSchema("acousticbrainz-high-level", hlPayload, {
    source: "acousticbrainz-high-level",
    requiredKeys: ["mbid", "danceability", "moodHappy", "moodSad"],
  });

  if (driftReport.detected) {
    recordDrift(driftReport);
    console.warn("[audioFeatures] acousticbrainz schema drift", driftReport);
    // Missing required keys — record drift and return null
    return null;
  }

  // Energy: prefer low-level averageEnergy, else use normalized loudness, else danceability proxy
  let energy: number;
  if (ll?.averageEnergy !== undefined) {
    energy = clamp01(ll.averageEnergy);
  } else if (ll?.loudness !== undefined && ll.loudness !== 0) {
    // average_loudness in AB is 0-1 range (RMS energy), not dB — use directly
    energy = clamp01(ll.loudness);
  } else {
    // Fallback: use danceability as a rough proxy for energy
    energy = clamp01(hl.danceability);
  }

  const tempo = ll?.bpm ?? 0;

  console.log("[audioFeatures] source=acousticbrainz", { trackId, mbid });

  return {
    trackId,
    valence: clamp01(hl.moodHappy),
    energy,
    tempo,
    danceability: clamp01(hl.danceability),
    acousticness: clamp01(hl.acoustic),
    source: "acousticbrainz",
  };
}

/**
 * Unified audio features with Spotify → AcousticBrainz fallback chain.
 *
 * @param spotifyTrackId - Spotify track ID
 * @param opts.accessToken - Spotify access token (required for Spotify leg)
 * @param opts.mbid        - MusicBrainz recording ID (skips MB lookup if provided)
 * @param opts.title       - Track title (for MB recording search)
 * @param opts.artist      - Artist name (for MB recording search)
 */
export async function getUnifiedAudioFeatures(
  spotifyTrackId: string,
  opts?: {
    accessToken?: string;
    mbid?: string;
    title?: string;
    artist?: string;
  }
): Promise<UnifiedAudioFeatures | null> {
  // ─── Step 1: Try Spotify batch (single track as array) ───────────────────
  if (opts?.accessToken) {
    try {
      const featuresMap = await getSpotifyAudioFeatures(opts.accessToken, [spotifyTrackId]);
      const feature = featuresMap[spotifyTrackId];

      if (feature) {
        // Schema validation: all required fields must be numbers
        const driftReport = validateSchema(
          "spotify-audio-features-unified",
          feature,
          SPOTIFY_DRIFT_EXPECTATION
        );

        if (driftReport.detected) {
          recordDrift(driftReport);
          console.warn("[audioFeatures] spotify schema drift — falling back to AB", {
            trackId: spotifyTrackId,
            drift: driftReport,
          });
          // Fall through to AB chain
        } else {
          // Additional drift check: tempo === 0 or all core values are falsy
          const hasDrift =
            feature.tempo === 0 ||
            (feature.valence === 0 &&
              feature.energy === 0 &&
              feature.danceability === 0 &&
              feature.acousticness === 0);

          if (hasDrift) {
            const zeroDrift = {
              source: "spotify-audio-features-unified",
              detected: true,
              missingKeys: [],
              unexpectedKeys: [],
              sampledAt: new Date().toISOString(),
            };
            recordDrift(zeroDrift);
            console.warn("[audioFeatures] spotify drift (zero values) — falling back to AB", {
              trackId: spotifyTrackId,
            });
            // Fall through to AB chain
          } else {
            console.log("[audioFeatures] source=spotify", { trackId: spotifyTrackId });
            return {
              trackId: spotifyTrackId,
              valence: feature.valence,
              energy: feature.energy,
              tempo: feature.tempo,
              danceability: feature.danceability,
              acousticness: feature.acousticness,
              source: "spotify",
            };
          }
        }
      }
      // feature not found for this trackId — fall through to AB
    } catch {
      // Spotify error — continue to AB chain
    }
  }

  // ─── Step 2: Resolve MBID if not provided ────────────────────────────────
  let mbid = opts?.mbid ?? null;

  if (!mbid && opts?.title && opts?.artist) {
    try {
      mbid = await searchMbRecording(opts.title, opts.artist);
    } catch {
      mbid = null;
    }
  }

  if (!mbid) {
    console.log("[audioFeatures] source=none (no mbid)", { trackId: spotifyTrackId });
    return null;
  }

  // ─── Step 3: Try AcousticBrainz ──────────────────────────────────────────
  // Drift mitigation: son 1 saatte 5+ drift raporu varsa AB'yi atla
  const abDriftCount = getDriftRate("acousticbrainz-high-level", 3600_000);
  if (abDriftCount > 5) {
    console.warn(
      "[audioFeaturesUnified] AB drift rate exceeded (" + abDriftCount + " in last hour), skipping AB",
      { trackId: spotifyTrackId }
    );
    return null;
  }
  try {
    const abFeatures = await mapAbToUnified(spotifyTrackId, mbid);
    if (abFeatures) return abFeatures;
  } catch {
    // AB error — fall through to null
  }

  // ─── Step 4: Both sources failed ─────────────────────────────────────────
  console.log("[audioFeatures] source=none (all sources failed)", {
    trackId: spotifyTrackId,
    mbid,
  });
  return null;
}

/**
 * Batch version: tries Spotify batch first (1 API call for all tracks),
 * then per-track AB fallback for missing/drifted tracks.
 *
 * @param tracks - Array of track descriptors
 * @param accessToken - Spotify access token
 */
export async function getUnifiedAudioFeaturesBatch(
  tracks: Array<{
    spotifyTrackId: string;
    title?: string;
    artist?: string;
    mbid?: string;
  }>,
  accessToken?: string
): Promise<Record<string, UnifiedAudioFeatures>> {
  if (tracks.length === 0) return {};

  const result: Record<string, UnifiedAudioFeatures> = {};
  const needsAbFallback: typeof tracks = [];

  // ─── Step 1: Single Spotify batch call for all tracks ────────────────────
  if (accessToken) {
    try {
      const allIds = tracks.map((t) => t.spotifyTrackId);
      const featuresMap = await getSpotifyAudioFeatures(accessToken, allIds);

      for (const track of tracks) {
        const feature = featuresMap[track.spotifyTrackId];
        if (!feature) {
          needsAbFallback.push(track);
          continue;
        }

        const driftReport = validateSchema(
          "spotify-audio-features-unified",
          feature,
          SPOTIFY_DRIFT_EXPECTATION
        );

        if (driftReport.detected) {
          recordDrift(driftReport);
          needsAbFallback.push(track);
          continue;
        }

        const hasDrift =
          feature.tempo === 0 ||
          (feature.valence === 0 &&
            feature.energy === 0 &&
            feature.danceability === 0 &&
            feature.acousticness === 0);

        if (hasDrift) {
          needsAbFallback.push(track);
          continue;
        }

        console.log("[audioFeatures] source=spotify (batch)", {
          trackId: track.spotifyTrackId,
        });
        result[track.spotifyTrackId] = {
          trackId: track.spotifyTrackId,
          valence: feature.valence,
          energy: feature.energy,
          tempo: feature.tempo,
          danceability: feature.danceability,
          acousticness: feature.acousticness,
          source: "spotify",
        };
      }
    } catch {
      // Spotify batch failed — all tracks need AB fallback
      needsAbFallback.push(...tracks);
    }
  } else {
    // No Spotify token — all tracks need AB fallback
    needsAbFallback.push(...tracks);
  }

  // ─── Step 2: Per-track AB fallback for tracks not resolved via Spotify ───
  await Promise.allSettled(
    needsAbFallback.map(async (track) => {
      try {
        const unified = await getUnifiedAudioFeatures(track.spotifyTrackId, {
          mbid: track.mbid,
          title: track.title,
          artist: track.artist,
          // No accessToken here — Spotify already failed for this track
        });
        if (unified) {
          result[track.spotifyTrackId] = unified;
        }
      } catch {
        // per-track error — leave undefined in result
      }
    })
  );

  return result;
}
