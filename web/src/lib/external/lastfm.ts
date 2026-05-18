// Last.fm API wrapper — artist similarity and tag/genre discovery endpoints.
// API key is read from LASTFM_API_KEY at call time; returns empty arrays if key is absent.
// All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE_URL = "https://ws.audioscrobbler.com/2.0/";

export interface LastfmArtist {
  name: string;
  mbid?: string;     // MusicBrainz ID
  match: number;     // similarity score 0-1
  url: string;
}

export interface LastfmTag {
  name: string;
  count: number;     // user weight
}

interface LastfmRawArtist {
  name: string;
  mbid?: string;
  match: string | number;
  url: string;
}

function normalizeArtistArray(raw: unknown): LastfmRawArtist[] {
  if (Array.isArray(raw)) return raw as LastfmRawArtist[];
  if (typeof raw === "object" && raw !== null) return [raw as LastfmRawArtist];
  return [];
}

// artist.getSimilar — yakın sanatçılar (limit varsayılan 30)
export async function getSimilarArtists(artistName: string, limit: number = 30): Promise<LastfmArtist[]> {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey) return [];

  if (isOpen('lastfm')) return [];

  return cacheOrFetch(
    { source: "lastfm", key: `similar-artists:${artistName}:limit=${limit}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("lastfm", 3000);
        if (!ok) return [];
        const params = new URLSearchParams({
          method: "artist.getSimilar",
          artist: artistName,
          api_key: apiKey,
          format: "json",
          limit: String(limit),
        });

        const res = await fetch(`${BASE_URL}?${params.toString()}`, {
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('lastfm');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("similarartists" in data)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const similarartists = (data as Record<string, unknown>).similarartists;

        if (
          typeof similarartists !== "object" ||
          similarartists === null ||
          !("artist" in similarartists)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const rawArtists = normalizeArtistArray((similarartists as Record<string, unknown>).artist);

        recordSuccess('lastfm');
        return rawArtists.map((a) => ({
          name: a.name,
          mbid: a.mbid || undefined,
          match: typeof a.match === "string" ? parseFloat(a.match) : a.match,
          url: a.url,
        }));
      } catch {
        recordFailure('lastfm');
        return [];
      }
    },
  );
}

// artist.getTopTracks — bir sanatçının en çok dinlenen parçaları
export interface LastfmTrack {
  name: string;
  artist: { name: string; mbid?: string };
  mbid?: string;
  playcount: number;
  url: string;
}

export async function getArtistTopTracks(artistName: string, limit: number = 10): Promise<LastfmTrack[]> {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey) return [];

  if (isOpen('lastfm')) return [];

  return cacheOrFetch(
    { source: "lastfm", key: `artist-top-tracks:${artistName}:limit=${limit}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("lastfm", 3000);
        if (!ok) return [];
        const params = new URLSearchParams({
          method: "artist.getTopTracks",
          artist: artistName,
          api_key: apiKey,
          format: "json",
          limit: String(limit),
        });

        const res = await fetch(`${BASE_URL}?${params.toString()}`, {
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('lastfm');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("toptracks" in data)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const toptracks = (data as Record<string, unknown>).toptracks;
        if (
          typeof toptracks !== "object" ||
          toptracks === null ||
          !("track" in toptracks) ||
          !Array.isArray((toptracks as Record<string, unknown>).track)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const tracks = (toptracks as { track: LastfmTrack[] }).track;
        recordSuccess('lastfm');
        return tracks.slice(0, limit).map((t) => ({
          name: t.name,
          artist: { name: artistName, mbid: t.artist?.mbid },
          mbid: t.mbid,
          playcount: typeof t.playcount === "number" ? t.playcount : parseInt(String(t.playcount || "0"), 10),
          url: t.url,
        }));
      } catch {
        recordFailure('lastfm');
        return [];
      }
    },
  );
}

// artist.getTopTags — sanatçının en çok tag'lendiği janr/mood'lar
export async function getArtistTopTags(artistName: string, limit: number = 30): Promise<LastfmTag[]> {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey) return [];

  if (isOpen('lastfm')) return [];

  return cacheOrFetch(
    { source: "lastfm", key: `artist-top-tags:${artistName}:limit=${limit}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("lastfm", 3000);
        if (!ok) return [];
        const params = new URLSearchParams({
          method: "artist.getTopTags",
          artist: artistName,
          api_key: apiKey,
          format: "json",
        });

        const res = await fetch(`${BASE_URL}?${params.toString()}`, {
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('lastfm');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("toptags" in data)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const toptags = (data as Record<string, unknown>).toptags;

        if (
          typeof toptags !== "object" ||
          toptags === null ||
          !("tag" in toptags) ||
          !Array.isArray((toptags as Record<string, unknown>).tag)
        ) {
          recordSuccess('lastfm');
          return [];
        }

        const tags = (toptags as { tag: LastfmTag[] }).tag;
        recordSuccess('lastfm');
        return tags.slice(0, limit);
      } catch {
        recordFailure('lastfm');
        return [];
      }
    },
  );
}
