"use client";

import { useEffect, useRef } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";
import { useBookStore } from "@/store/useBookStore";
import { useStore } from "@/store/useStore";
import { useMusicStore } from "@/store/useMusicStore";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const initialize = useAuthStore((s) => s.initialize);
  const user = useAuthStore((s) => s.user);

  const loadMovies = useMovieStore((s) => s.loadFromSupabase);
  const loadSeries = useSeriesStore((s) => s.loadFromSupabase);
  const loadBooks = useBookStore((s) => s.loadFromSupabase);
  const loadStore = useStore((s) => s.loadFromSupabase);
  const loadMusic = useMusicStore((s) => s.loadFromSupabase);

  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    initialize().then((cleanup) => {
      cleanupRef.current = cleanup;
    });
    return () => cleanupRef.current?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return;
    loadMovies(user.id);
    loadSeries(user.id);
    loadBooks(user.id);
    loadStore(user.id);
    loadMusic(user.id);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <>{children}</>;
}
