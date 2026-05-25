"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { locales, type Language, type Locale } from "./locales";
import { getSupabaseClient } from "@/lib/supabase";

export type ActiveModule = "curator" | "profile";
export type CuratorTab = "movies" | "series" | "books" | "music";

interface AppState {
  // Supabase sync
  userId: string | null;
  isHydrated: boolean;
  loadFromSupabase: (userId: string) => Promise<void>;
  /** Farklı kullanıcıya geçişte user-scoped state'i temizler (UI tercihleri korunur). */
  resetForNewUser: () => void;

  // i18n
  language: Language;
  t: Locale;
  setLanguage: (lang: Language) => void;

  // Top-level Navigation
  activeModule: ActiveModule;
  setActiveModule: (module: ActiveModule) => void;

  // Curator
  activeCuratorTab: CuratorTab;
  setActiveCuratorTab: (tab: CuratorTab) => void;
}

// ─── Supabase helpers ──────────────────────────────────────────────────────
async function syncPrefs(
  userId: string,
  patch: Partial<{ language: string }>,
) {
  const sb = getSupabaseClient();
  await sb
    .from("user_preferences")
    .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
}

// ─────────────────────────────────────────────────────────────────────────────

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Supabase sync
      userId: null,
      isHydrated: false,

      resetForNewUser: () => {
        set({
          userId: null,
          isHydrated: false,
        });
      },

      loadFromSupabase: async (userId: string) => {
        const sb = getSupabaseClient();
        set({ userId });

        const { data: prefs } = await sb
          .from("user_preferences")
          .select("language")
          .eq("user_id", userId)
          .maybeSingle();

        const patch: Partial<AppState> = { isHydrated: true };
        if (prefs?.language) {
          const lang = prefs.language as Language;
          patch.language = lang;
          patch.t = locales[lang] ?? locales["tr"];
        }
        set(patch);
      },

      // i18n
      language: "tr",
      t: locales["tr"],
      setLanguage: (lang) => {
        set({ language: lang, t: locales[lang] });
        const { userId } = get();
        if (userId) syncPrefs(userId, { language: lang });
      },

      // Navigation
      activeModule: "curator",
      setActiveModule: (module) => set({ activeModule: module }),

      // Curator
      activeCuratorTab: "movies",
      setActiveCuratorTab: (tab) => set({ activeCuratorTab: tab }),
    }),
    {
      name: "kozmos-store",
      partialize: (state) => ({
        language: state.language,
        activeModule: state.activeModule,
        activeCuratorTab: state.activeCuratorTab,
      }),
    },
  ),
);
