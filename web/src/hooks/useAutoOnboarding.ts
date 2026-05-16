"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/useAuthStore";

const DEDUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 saat

function storageKey(userId: string): string {
  return `onboarding_last_${userId}`;
}

function shouldSkip(userId: string): boolean {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return false;
    const ts = parseInt(raw, 10);
    if (isNaN(ts)) return false;
    return Date.now() - ts < DEDUP_TTL_MS;
  } catch {
    return false;
  }
}

function markDone(userId: string): void {
  try {
    localStorage.setItem(storageKey(userId), String(Date.now()));
  } catch {
    // localStorage erişim hatası — sessiz geç
  }
}

/**
 * Kullanıcı login olduktan sonra per-session, per-user bir kez
 * /api/onboarding/refresh endpoint'ini arka planda tetikler.
 *
 * LocalStorage dedup: aynı kullanıcı için 24 saat içinde tekrar tetiklenmez.
 */
export function useAutoOnboarding(): void {
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    const userId = user?.id;

    // Kullanıcı giriş yapmamış veya guest
    if (!userId || userId === "guest-local") return;

    // 24 saat içinde zaten tetiklendiyse atla
    if (shouldSkip(userId)) return;

    // Timestamp'i hemen yaz — çift tetiklenmeyi önler (StrictMode vb.)
    markDone(userId);

    // Fire-and-forget
    fetch("/api/onboarding/refresh", {
      method: "POST",
      credentials: "include",
    }).catch(() => {
      // Hata UX'i bozmasın — sessiz geç
    });
  }, [user?.id]);
}
