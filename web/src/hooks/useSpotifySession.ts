"use client";

import { useEffect, useRef, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";

export function useSpotifySession() {
  const { spotifyConnected, spotifyUser, setSpotifyConnected, clearSpotifyConnection } =
    useMusicStore();
  const checkedRef = useRef(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;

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
  }, [setSpotifyConnected, clearSpotifyConnection]);

  const disconnect = async () => {
    await fetch("/api/auth/spotify/me", { method: "DELETE" });
    clearSpotifyConnection();
  };

  const connect = () => {
    window.location.href = "/api/auth/spotify";
  };

  return { spotifyConnected, spotifyUser, checking, connect, disconnect };
}
