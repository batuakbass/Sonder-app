"use client";

import { useEffect, useRef, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { useAuthStore } from "@/store/useAuthStore";

export function useSpotifySession() {
  const { spotifyConnected, spotifyUser, setSpotifyConnected, clearSpotifyConnection } =
    useMusicStore();
  const { user, signInWithSpotify, signOut: authSignOut } = useAuthStore();
  const checkedRef = useRef(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;

    if (user) {
      // Supabase session mevcut — user_metadata'dan Spotify profilini al
      const meta = user.user_metadata ?? {};
      setSpotifyConnected({
        id: meta.provider_id ?? user.id,
        name: meta.full_name ?? meta.name ?? "Kullanıcı",
        imageUrl: meta.avatar_url ?? null,
      });
      setChecking(false);
    } else {
      // Supabase session yoksa eski cookie tabanlı auth'u kontrol et (fallback)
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
    }
  }, [user, setSpotifyConnected, clearSpotifyConnection]);

  const disconnect = async () => {
    // Hem Supabase'den hem eski Spotify cookie'lerinden çıkış yap
    await authSignOut();
    await fetch("/api/auth/spotify/me", { method: "DELETE" }).catch(() => {});
    clearSpotifyConnection();
  };

  return {
    spotifyConnected,
    spotifyUser,
    checking,
    connect: signInWithSpotify,
    disconnect,
  };
}
