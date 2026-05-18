// Spotify Web API wrapper — read-only recommendation and metadata endpoints.
// Caller is responsible for obtaining and refreshing the access token (see lib/spotify-auth.ts).
// All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";
import { validateSchema, recordDrift } from "./schemaDrift";
import { cacheOrFetch } from "@/lib/cache/external";

// Spotify audio-features için beklenen şema
const AUDIO_FEATURES_EXPECTATION = {
  source: "spotify-audio-features",
  requiredKeys: ["valence", "energy", "tempo", "danceability", "acousticness"],
  optionalKeys: ["id", "speechiness", "loudness", "instrumentalness", "mode",
    "key", "time_signature", "liveness", "duration_ms", "analysis_url", "track_href", "type", "uri"],
} as const;

const BASE_URL = "https://api.spotify.com/v1";

export interface SpotifyTrack {
  id: string;
  name: string;
  uri: string;
  preview_url: string | null;
  duration_ms: number;
  artists: Array<{ id: string; name: string }>;
  album: { id: string; name: string; images: Array<{ url: string; width: number; height: number }> };
  external_urls: { spotify: string };
}

export interface SpotifyAudioFeatures {
  id: string;
  tempo: number;            // BPM
  energy: number;           // 0-1
  valence: number;          // 0-1, mutluluk
  danceability: number;     // 0-1
  acousticness: number;     // 0-1
  speechiness: number;      // 0-1
  loudness: number;         // dB, usually -60 to 0
  instrumentalness: number; // 0-1
  mode: number;             // 0=minor, 1=major
}

export interface SpotifyArtist {
  id: string;
  name: string;
  genres: string[];
  popularity: number;
  images: Array<{ url: string; width: number; height: number }>;
}

function spotifyHeaders(accessToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
}

// Retry wrapper for transient Spotify errors (503, 502, 504, 429).
// Exported so route handlers can reuse it without duplicating backoff logic.
// 401 is returned immediately — caller's auth flow handles token refresh.
export async function spotifyFetchWithRetry(
  url: string,
  opts: RequestInit,
  retries = 3
): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url, opts);
    if (res.status === 401) {
      // Token expired — return immediately so caller can refresh and retry
      return res;
    }
    if (
      res.status === 503 ||
      res.status === 429 ||
      res.status === 502 ||
      res.status === 504
    ) {
      const retryAfter = res.headers.get("retry-after");
      const delay = retryAfter
        ? Math.min(Number(retryAfter) * 1000, 8000)
        : Math.min(1000 * 2 ** i, 8000);
      await new Promise<void>((r) => setTimeout(r, delay));
      continue;
    }
    return res;
  }
  // All retries exhausted — last attempt
  return fetch(url, opts);
}

// GET /v1/recommendations — Spotify'ın kendi öneri motoru
// Seeds: max 5 toplam (artistIds + trackIds + genres ≤ 5)
// Targets: opsiyonel mood/audio anchors
export async function getSpotifyRecommendations(
  accessToken: string,
  seeds: {
    artistIds?: string[];
    trackIds?: string[];
    genres?: string[];
  },
  targets?: {
    valence?: number;
    energy?: number;
    tempo?: number;
    danceability?: number;
    acousticness?: number;
  },
  limit: number = 30
): Promise<SpotifyTrack[]> {
  const { artistIds = [], trackIds = [], genres = [] } = seeds;

  if (artistIds.length === 0 && trackIds.length === 0 && genres.length === 0) {
    return [];
  }

  if (isOpen('spotify')) return [];

  try {
    const ok = await acquireSlot("spotify", 3000);
    if (!ok) return [];
    const params = new URLSearchParams();

    if (artistIds.length > 0) params.set("seed_artists", artistIds.join(","));
    if (trackIds.length > 0) params.set("seed_tracks", trackIds.join(","));
    if (genres.length > 0) params.set("seed_genres", genres.join(","));

    params.set("limit", String(Math.min(limit, 100)));

    if (targets) {
      if (targets.valence !== undefined) params.set("target_valence", String(targets.valence));
      if (targets.energy !== undefined) params.set("target_energy", String(targets.energy));
      if (targets.tempo !== undefined) params.set("target_tempo", String(targets.tempo));
      if (targets.danceability !== undefined) params.set("target_danceability", String(targets.danceability));
      if (targets.acousticness !== undefined) params.set("target_acousticness", String(targets.acousticness));
    }

    const res = await spotifyFetchWithRetry(`${BASE_URL}/recommendations?${params.toString()}`, {
      headers: spotifyHeaders(accessToken),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) {
        recordFailure('spotify');
      }
      return [];
    }

    const data = (await res.json()) as unknown;

    if (
      typeof data !== "object" ||
      data === null ||
      !("tracks" in data) ||
      !Array.isArray((data as Record<string, unknown>).tracks)
    ) {
      recordSuccess('spotify');
      return [];
    }

    recordSuccess('spotify');
    return (data as { tracks: SpotifyTrack[] }).tracks;
  } catch {
    recordFailure('spotify');
    return [];
  }
}

// GET /v1/audio-features?ids=... — Batch (max 100 ID per call)
// Automatically chunks into groups of 100 and returns a flattened map by track ID.
export async function getSpotifyAudioFeatures(
  accessToken: string,
  trackIds: string[]
): Promise<Record<string, SpotifyAudioFeatures>> {
  if (trackIds.length === 0) return {};

  const result: Record<string, SpotifyAudioFeatures> = {};
  const chunks: string[][] = [];

  for (let i = 0; i < trackIds.length; i += 100) {
    chunks.push(trackIds.slice(i, i + 100));
  }

  for (const chunk of chunks) {
    if (isOpen('spotify')) break;
    try {
      const ok = await acquireSlot("spotify", 3000);
      if (!ok) continue;
      const params = new URLSearchParams({ ids: chunk.join(",") });

      const res = await spotifyFetchWithRetry(`${BASE_URL}/audio-features?${params.toString()}`, {
        headers: spotifyHeaders(accessToken),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) {
          recordFailure('spotify');
        }
        continue;
      }

      const data = (await res.json()) as unknown;

      if (
        typeof data !== "object" ||
        data === null ||
        !("audio_features" in data) ||
        !Array.isArray((data as Record<string, unknown>).audio_features)
      ) {
        recordSuccess('spotify');
        continue;
      }

      const features = (data as { audio_features: Array<SpotifyAudioFeatures | null> }).audio_features;
      recordSuccess('spotify');

      for (const feature of features) {
        if (feature === null || typeof feature !== "object" || !("id" in feature)) {
          continue;
        }

        // Şema kayması kontrolü — gerekli anahtarlar eksikse uyar ve atla
        const driftReport = validateSchema(
          "spotify-audio-features",
          feature,
          AUDIO_FEATURES_EXPECTATION
        );

        if (driftReport.detected) {
          recordDrift(driftReport);
          console.warn("[SCHEMA-DRIFT]", driftReport);
          // B-plan: AcousticBrainz mbid olmadan çağrılamaz; null dön (çağıran tarafa bırakılır)
          // Drift tespit edildiğinde bu track'i sonuç setine ekleme
          continue;
        }

        result[feature.id] = feature;
      }
    } catch {
      recordFailure('spotify');
      // Continue processing remaining chunks even if one fails
    }
  }

  return result;
}

// GET /v1/artists/{id}/related-artists
export async function getRelatedArtists(
  accessToken: string,
  artistId: string
): Promise<SpotifyArtist[]> {
  if (isOpen('spotify')) return [];

  return cacheOrFetch(
    { source: "spotify", key: `related-artists:${artistId}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("spotify", 3000);
        if (!ok) return [];
        const res = await spotifyFetchWithRetry(`${BASE_URL}/artists/${encodeURIComponent(artistId)}/related-artists`, {
          headers: spotifyHeaders(accessToken),
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('spotify');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("artists" in data) ||
          !Array.isArray((data as Record<string, unknown>).artists)
        ) {
          recordSuccess('spotify');
          return [];
        }

        recordSuccess('spotify');
        return (data as { artists: SpotifyArtist[] }).artists;
      } catch {
        recordFailure('spotify');
        return [];
      }
    },
  );
}

// GET /v1/search?type=artist — name → artist ID lookup, returns best match or null
export async function searchSpotifyArtist(
  accessToken: string,
  artistName: string
): Promise<SpotifyArtist | null> {
  if (isOpen('spotify')) return null;

  return cacheOrFetch(
    { source: "spotify", key: `search-artist:${artistName}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("spotify", 3000);
        if (!ok) return null;
        const params = new URLSearchParams({
          q: artistName,
          type: "artist",
          limit: "1",
        });

        const res = await spotifyFetchWithRetry(`${BASE_URL}/search?${params.toString()}`, {
          headers: spotifyHeaders(accessToken),
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('spotify');
          }
          return null;
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("artists" in data)
        ) {
          recordSuccess('spotify');
          return null;
        }

        const artists = (data as Record<string, unknown>).artists;

        if (
          typeof artists !== "object" ||
          artists === null ||
          !("items" in artists) ||
          !Array.isArray((artists as Record<string, unknown>).items)
        ) {
          recordSuccess('spotify');
          return null;
        }

        const items = (artists as { items: SpotifyArtist[] }).items;
        recordSuccess('spotify');
        return items.length > 0 ? items[0] : null;
      } catch {
        recordFailure('spotify');
        return null;
      }
    },
  );
}
