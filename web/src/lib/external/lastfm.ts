// Last.fm API wrapper — artist similarity and tag/genre discovery endpoints.
// API key is read from LASTFM_API_KEY at call time; returns empty arrays if key is absent.
// All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";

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

    if (!res.ok) return [];

    const data = (await res.json()) as unknown;

    if (
      typeof data !== "object" ||
      data === null ||
      !("similarartists" in data)
    ) {
      return [];
    }

    const similarartists = (data as Record<string, unknown>).similarartists;

    if (
      typeof similarartists !== "object" ||
      similarartists === null ||
      !("artist" in similarartists)
    ) {
      return [];
    }

    const rawArtists = normalizeArtistArray((similarartists as Record<string, unknown>).artist);

    return rawArtists.map((a) => ({
      name: a.name,
      mbid: a.mbid || undefined,
      match: typeof a.match === "string" ? parseFloat(a.match) : a.match,
      url: a.url,
    }));
  } catch {
    return [];
  }
}

// artist.getTopTags — sanatçının en çok tag'lendiği janr/mood'lar
export async function getArtistTopTags(artistName: string, limit: number = 30): Promise<LastfmTag[]> {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey) return [];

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

    if (!res.ok) return [];

    const data = (await res.json()) as unknown;

    if (
      typeof data !== "object" ||
      data === null ||
      !("toptags" in data)
    ) {
      return [];
    }

    const toptags = (data as Record<string, unknown>).toptags;

    if (
      typeof toptags !== "object" ||
      toptags === null ||
      !("tag" in toptags) ||
      !Array.isArray((toptags as Record<string, unknown>).tag)
    ) {
      return [];
    }

    const tags = (toptags as { tag: LastfmTag[] }).tag;
    return tags.slice(0, limit);
  } catch {
    return [];
  }
}
