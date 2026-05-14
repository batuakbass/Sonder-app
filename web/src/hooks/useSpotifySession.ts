"use client";

import { useEffect, useRef, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import { useAuthStore } from "@/store/useAuthStore";

export function useSpotifySession() {
  const { spotifyConnected, spotifyUser, setSpotifyConnected, clearSpotifyConnection } =
    useMusicStore();
  const { user, signOut: authSignOut } = useAuthStore();
  const checkedRef = useRef<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const provider =
      (user?.app_metadata as { provider?: string } | undefined)?.provider ?? null;
    // Kullanıcı kimliği veya provider değiştiğinde tekrar kontrol et.
    const cacheKey = `${user?.id ?? "anon"}:${provider ?? "none"}`;
    if (checkedRef.current === cacheKey) return;
    checkedRef.current = cacheKey;
    setChecking(true);

    if (user && provider === "spotify") {
      // Supabase session Spotify üzerinden açıldı — user_metadata'dan Spotify profilini al
      const meta = user.user_metadata ?? {};
      setSpotifyConnected({
        id: meta.provider_id ?? user.id,
        name: meta.full_name ?? meta.name ?? "Kullanıcı",
        imageUrl: meta.avatar_url ?? null,
      });
      setChecking(false);
    } else {
      // Google ile giriş yapan veya Supabase session'ı olmayan kullanıcı:
      // Spotify opsiyonel olarak eski cookie tabanlı auth üzerinden bağlanmış olabilir.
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

  const connect = () => {
    // Native Spotify OAuth — Supabase'den bağımsız.
    // Sadece müzik API erişimi için cookie tabanlı token saklar.
    // Kullanıcı Google ile giriş yapmış olabilir veya anonim olabilir, fark etmez.
    if (typeof window !== "undefined") {
      window.location.href = "/api/auth/spotify";
    }
  };

  const disconnect = async () => {
    const provider =
      (user?.app_metadata as { provider?: string } | undefined)?.provider ?? null;
    // Legacy: eski Spotify-Supabase user'ları için Supabase sign-out.
    // Yeni sistemde Spotify artık identity provider değil, sadece müzik bağlantısı.
    if (provider === "spotify") {
      await authSignOut();
    }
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
