"use client";

import { create } from "zustand";
import type { User, Session, AuthChangeEvent } from "@supabase/supabase-js";
import { getSupabaseClient } from "@/lib/supabase";

interface AuthState {
  user: User | null;
  session: Session | null;
  isLoading: boolean;

  initialize: () => Promise<() => void>;
  signInWithSpotify: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set) => ({
  user: null,
  session: null,
  isLoading: true,

  initialize: async () => {
    const supabase = getSupabaseClient();

    // Mevcut session'ı kontrol et
    const {
      data: { session },
    } = await supabase.auth.getSession();

    set({
      user: session?.user ?? null,
      session,
      isLoading: false,
    });

    // Auth değişikliklerini dinle (login/logout/token refresh)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
      set({
        user: session?.user ?? null,
        session,
        isLoading: false,
      });
    });

    // Cleanup fonksiyonunu döndür (AuthProvider unmount'ta çağırır)
    return () => subscription.unsubscribe();
  },

  signInWithSpotify: async () => {
    const supabase = getSupabaseClient();
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

    await supabase.auth.signInWithOAuth({
      provider: "spotify",
      options: {
        redirectTo: `${origin}/api/auth/callback`,
        scopes: [
          "user-top-read",
          "user-read-recently-played",
          "playlist-modify-private",
          "playlist-modify-public",
          "playlist-read-private",
          "playlist-read-collaborative",
          "user-read-private",
          "user-read-email",
          "user-read-playback-state",
          "user-read-currently-playing",

          "user-library-modify",
          "user-modify-playback-state",
        ].join(" "),
      },
    });
  },

  signInWithGoogle: async () => {
    const supabase = getSupabaseClient();
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/api/auth/callback`,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });
  },

  signOut: async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    set({ user: null, session: null });
  },
}));
