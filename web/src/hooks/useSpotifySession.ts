"use client";

import { useEffect, useRef, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { useAuthStore } from "@/store/useAuthStore";

export function useSpotifySession() {
  const { spotifyConnected, spotifyUser, setSpotifyConnected, clearSpotifyConnection } =
    useMusicStore();
  const user = useAuthStore((s) => s.user);
  const checkedRef = useRef<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    // Spotify artık kimlik provider'ı değil — sadece cookie tabanlı eklenti.
    // Kullanıcı kimliği değişse bile (anon ↔ Gmail) Spotify bağlantısı bağımsız.
    const cacheKey = user?.id ?? "anon";
    if (checkedRef.current === cacheKey) return;
    checkedRef.current = cacheKey;
    setChecking(true);

    fetch("/api/auth/spotify/me")
      .then((res) => res.json())
      .then((data) => {
        if (data.connected && data.user) {
          setSpotifyConnected(data.user);
        } else {
          clearSpotifyConnection();
        }
      })
      .catch(() => clearSpotifyConnection())
      .finally(() => setChecking(false));
  }, [user, setSpotifyConnected, clearSpotifyConnection]);

  const connect = () => {
    // Native Spotify OAuth — Supabase'den tamamen bağımsız.
    // Anon ya da Gmail bağlı, fark etmez.
    if (typeof window !== "undefined") {
      window.location.href = "/api/auth/spotify";
    }
  };

  const disconnect = async () => {
    // Sadece Spotify cookie + DB row temizler. Gmail oturumuna DOKUNMAZ.
    await fetch("/api/auth/spotify/me", { method: "DELETE" }).catch(() => {});
    clearSpotifyConnection();
    checkedRef.current = null;
  };

  return {
    spotifyConnected,
    spotifyUser,
    checking,
    connect,
    disconnect,
  };
}
