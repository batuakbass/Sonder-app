"use client";

import { useEffect, useRef } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";
import { useBookStore } from "@/store/useBookStore";
import { useStore } from "@/store/useStore";
import { useMusicStore } from "@/store/useMusicStore";

/**
 * Auth + Store senkronizasyon orchestrator.
 *
 * Üç farklı user.id geçişini ayırt eder:
 *
 *   null → user.id           = anon → Gmail   → MERGE (lokal upload + remote indir)
 *   user.id → null            = Gmail → anon  → NO-OP (lokal kalsın, offline mod)
 *   user.id A → user.id B    = farklı Gmail   → RESET + LOAD (A'nın verisi B'ye sızmasın)
 *
 * loadFromSupabase her store'da merge davranışı yapar; resetForNewUser önce
 * temizler ki userA → userB geçişinde A'nın lokal verisi B'nin remote'una karışmasın.
 */
export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const initialize = useAuthStore((s) => s.initialize);
  const user = useAuthStore((s) => s.user);

  const cleanupRef = useRef<(() => void) | null>(null);
  // undefined = henüz mount edilmedi, null = anonim, string = Gmail user.id
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    initialize().then((cleanup) => {
      cleanupRef.current = cleanup;
    });
    return () => cleanupRef.current?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const newId = user?.id ?? null;
    const prev = prevUserIdRef.current;
    prevUserIdRef.current = newId;

    // İlk mount (prev === undefined)
    if (prev === undefined) {
      if (newId) loadAll(newId);
      return;
    }

    // Anon → Gmail: MERGE
    if (prev === null && newId !== null) {
      loadAll(newId);
      return;
    }

    // Gmail → Anon: NO-OP, lokal kalsın
    if (prev !== null && newId === null) {
      return;
    }

    // User A → User B (her ikisi non-null ve farklı)
    if (prev !== null && newId !== null && prev !== newId) {
      resetAllStores();
      loadAll(newId);
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <>{children}</>;
}

function loadAll(userId: string) {
  Promise.all([
    useMovieStore.getState().loadFromSupabase(userId),
    useSeriesStore.getState().loadFromSupabase(userId),
    useBookStore.getState().loadFromSupabase(userId),
    useStore.getState().loadFromSupabase(userId),
    useMusicStore.getState().loadFromSupabase(userId),
  ]).catch((err) => {
    console.error("[AuthProvider] Store load hatası:", err);
  });
}

function resetAllStores() {
  useMovieStore.getState().resetForNewUser();
  useSeriesStore.getState().resetForNewUser();
  useBookStore.getState().resetForNewUser();
  useStore.getState().resetForNewUser();
  useMusicStore.getState().resetForNewUser();
}
