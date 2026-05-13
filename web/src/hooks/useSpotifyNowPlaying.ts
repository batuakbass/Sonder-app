"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface NowPlayingTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumArtUrl?: string | null;
  spotifyUrl?: string;
  progressMs?: number;
  durationMs?: number;
}

export type PlaybackAction = "play" | "pause" | "next" | "previous";
export type PlaybackError = "no_device" | "premium_required" | "auth" | "unknown" | null;

interface UseSpotifyNowPlayingResult {
  nowPlaying: NowPlayingTrack | null;
  isPlaying: boolean;
  isLoading: boolean;
  error: PlaybackError;
  controls: {
    play: () => Promise<void>;
    pause: () => Promise<void>;
    next: () => Promise<void>;
    previous: () => Promise<void>;
  };
  refresh: () => void;
}

const POLL_MS = 15000;

export function useSpotifyNowPlaying(enabled: boolean): UseSpotifyNowPlayingResult {
  const [nowPlaying, setNowPlaying] = useState<NowPlayingTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<PlaybackError>(null);
  const authFailRef = useRef(0);

  const fetchOnce = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await fetch("/api/spotify/currently-playing", { cache: "no-store" });
      const data = await res.json();
      if (data.playing && data.track) {
        setNowPlaying(data.track);
        setIsPlaying(true);
        authFailRef.current = 0;
      } else {
        setIsPlaying(false);
        // playing=false geldiğinde track'i sıfırlama; son çalan görünmeye devam etsin
      }
    } catch {
      // sessiz geç — sonraki poll'da tekrar denenecek
    } finally {
      setIsLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    setIsLoading(true);
    fetchOnce();
    const id = setInterval(fetchOnce, POLL_MS);
    return () => clearInterval(id);
  }, [enabled, fetchOnce]);

  const sendAction = useCallback(
    async (action: PlaybackAction) => {
      setError(null);
      try {
        const res = await fetch("/api/spotify/playback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (res.status === 401) {
          authFailRef.current += 1;
          setError("auth");
          return;
        }
        if (res.status === 403) {
          setError("premium_required");
          return;
        }
        if (res.status === 404) {
          setError("no_device");
          return;
        }
        if (!res.ok) {
          setError("unknown");
          return;
        }
        // Eylem başarılı — kısa bir gecikme sonrası tazele
        setTimeout(fetchOnce, 400);
      } catch {
        setError("unknown");
      }
    },
    [fetchOnce]
  );

  return {
    nowPlaying,
    isPlaying,
    isLoading,
    error,
    controls: {
      play: () => sendAction("play"),
      pause: () => sendAction("pause"),
      next: () => sendAction("next"),
      previous: () => sendAction("previous"),
    },
    refresh: fetchOnce,
  };
}
