"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface SpotifyPlaylist {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  owner: string;
  isPublic: boolean;
  isOwn: boolean;
}

export interface AddTrackInput {
  title: string;
  artist: string;
  spotifyId?: string;
}

interface PlaylistCache {
  fetchedAt: number;
  playlists: SpotifyPlaylist[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
let cache: PlaylistCache | null = null;

interface UseSpotifyPlaylistsResult {
  playlists: SpotifyPlaylist[];
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  addToPlaylist: (playlistId: string, tracks: AddTrackInput[]) => Promise<{ ok: boolean; tracksAdded?: number; error?: string }>;
  createPlaylistWithTracks: (
    title: string,
    tracks: AddTrackInput[],
    description?: string
  ) => Promise<{ ok: boolean; playlistId?: string; playlistUrl?: string; tracksAdded?: number; error?: string }>;
}

export function useSpotifyPlaylists(enabled: boolean): UseSpotifyPlaylistsResult {
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>(cache?.playlists ?? []);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const fetchPlaylists = useCallback(async () => {
    if (inFlightRef.current) return inFlightRef.current;
    setIsLoading(true);
    setError(null);
    const p = (async () => {
      try {
        const res = await fetch("/api/spotify/playlists", { cache: "no-store" });
        if (!res.ok) {
          setError("Playlist'ler yüklenemedi.");
          return;
        }
        const data = await res.json();
        const own = (data.playlists || []).filter((p: SpotifyPlaylist) => p.isOwn);
        cache = { fetchedAt: Date.now(), playlists: own };
        setPlaylists(own);
      } catch {
        setError("Bağlantı hatası.");
      } finally {
        setIsLoading(false);
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const fresh = cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS;
    if (!fresh) fetchPlaylists();
  }, [enabled, fetchPlaylists]);

  const refresh = useCallback(async () => {
    cache = null;
    await fetchPlaylists();
  }, [fetchPlaylists]);

  const addToPlaylist = useCallback(
    async (playlistId: string, tracks: AddTrackInput[]) => {
      try {
        const res = await fetch("/api/spotify/add-tracks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playlistId, tracks }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || "Ekleme başarısız." };
        return { ok: true, tracksAdded: data.tracksAdded };
      } catch {
        return { ok: false, error: "Bağlantı hatası." };
      }
    },
    []
  );

  const createPlaylistWithTracks = useCallback(
    async (title: string, tracks: AddTrackInput[], description?: string) => {
      try {
        const res = await fetch("/api/spotify/create-playlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, description, tracks }),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || "Playlist oluşturulamadı." };
        // Cache'i temizle — yeni playlist'in görünmesi için
        cache = null;
        return {
          ok: true,
          playlistId: data.playlistId,
          playlistUrl: data.playlistUrl,
          tracksAdded: data.tracksAdded,
        };
      } catch {
        return { ok: false, error: "Bağlantı hatası." };
      }
    },
    []
  );

  return {
    playlists,
    isLoading,
    error,
    refresh,
    addToPlaylist,
    createPlaylistWithTracks,
  };
}
