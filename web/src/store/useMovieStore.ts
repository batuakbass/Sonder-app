"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getSupabaseClient } from "@/lib/supabase";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface MovieDNA {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
  atmosphere: string[];
  themes: string[];
  cinematography: string[];
}

export interface MovieItem {
  id: string;
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number;
  dna?: MovieDNA;
}

export interface DiscoverMovieItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
}

interface MovieState {
  movieLibrary: MovieItem[];
  userMovieDNA: MovieDNA | null;
  discoverQueue: DiscoverMovieItem[];
  rejectedMovies: number[];
  isHydrated: boolean;

  loadFromSupabase: (userId: string) => Promise<void>;

  addMovie: (movie: Omit<MovieItem, "id">) => Promise<void>;
  removeMovie: (id: string) => Promise<void>;
  updateMovieStatus: (id: string, status: MovieItem["status"]) => Promise<void>;
  rateMovie: (id: string, rating: number) => Promise<void>;

  analyzeMovieDNA: (
    id: string,
    tmdbId: number,
    title: string
  ) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  setDiscoverQueue: (queue: DiscoverMovieItem[]) => void;
  removeFromDiscoverQueue: (tmdbId: number) => void;
  addFromDiscover: (item: DiscoverMovieItem) => Promise<void>;
}

// ── Hesaplama yardımcıları ───────────────────────────────────────────────────

function averageNumbers(values: number[]): number {
  if (values.length === 0) return 5;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function mostFrequent(arrays: string[][]): string[] {
  const freq: Record<string, number> = {};
  for (const arr of arrays) {
    for (const val of arr) {
      freq[val] = (freq[val] || 0) + 1;
    }
  }
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([val]) => val);
}

// ── Supabase satır → MovieItem dönüşümü ─────────────────────────────────────

function rowToMovie(row: Record<string, unknown>): MovieItem {
  return {
    id: row.id as string,
    tmdbId: row.tmdb_id as number,
    title: row.title as string,
    posterUrl: (row.poster_url as string) ?? "",
    year: (row.year as string) ?? "",
    overview: (row.overview as string) ?? "",
    status: (row.status as MovieItem["status"]) ?? "backlog",
    rating: row.rating != null ? (row.rating as number) : undefined,
    dna: row.dna != null ? (row.dna as MovieDNA) : undefined,
  };
}

// ── Store ─────────────────────────────────────────────────────────────────────

export const useMovieStore = create<MovieState>()(
  persist(
    (set, get) => ({
  movieLibrary: [],
  userMovieDNA: null,
  discoverQueue: [],
  rejectedMovies: [],
  isHydrated: false,

  // ── Supabase'den yükle ─────────────────────────────────────────────────────
  loadFromSupabase: async (userId) => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("movies")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[useMovieStore] loadFromSupabase hatası:", error.message);
      set({ isHydrated: true });
      return;
    }

    if (!data?.length) {
      // Supabase boş — local veriyi koru, varsa Supabase'e yükle
      set({ isHydrated: true });
      const local = get().movieLibrary;
      if (local.length > 0) {
        local.forEach((m) => {
          supabase.from("movies").upsert({
            id: m.id, user_id: userId, tmdb_id: m.tmdbId, title: m.title,
            poster_url: m.posterUrl, year: m.year, overview: m.overview,
            status: m.status, rating: m.rating ?? null, dna: m.dna ?? null,
          }).then(undefined, () => {});
        });
      }
      return;
    }

    const movies = data.map(rowToMovie);
    set({ movieLibrary: movies, isHydrated: true });
    get().recomputeUserDNA();
  },

  // ── CRUD ──────────────────────────────────────────────────────────────────

  addMovie: async (movie) => {
    const exists = get().movieLibrary.some((m) => m.tmdbId === movie.tmdbId);
    if (exists) return;

    const newMovie: MovieItem = { ...movie, id: uuidv4() };

    // Anında ekrana yansıt (optimistic)
    set((state) => ({ movieLibrary: [newMovie, ...state.movieLibrary] }));

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("movies")
      .upsert({
        id: newMovie.id,
        user_id: session.user.id,
        tmdb_id: movie.tmdbId,
        title: movie.title,
        poster_url: movie.posterUrl,
        year: movie.year,
        overview: movie.overview,
        status: movie.status,
        rating: movie.rating ?? null,
        dna: movie.dna ?? null,
      })
      .then(undefined, () => console.error("[useMovieStore] addMovie sync hatası:"));
  },

  removeMovie: async (id) => {
    set((state) => ({ movieLibrary: state.movieLibrary.filter((m) => m.id !== id) }));
    get().recomputeUserDNA();

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("movies")
      .delete()
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useMovieStore] removeMovie sync hatası:"));
  },

  updateMovieStatus: async (id, status) => {
    set((state) => ({
      movieLibrary: state.movieLibrary.map((m) => (m.id === id ? { ...m, status } : m)),
    }));

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("movies")
      .update({ status })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useMovieStore] updateStatus sync hatası:"));
  },

  rateMovie: async (id, rating) => {
    set((state) => ({
      movieLibrary: state.movieLibrary.map((m) => (m.id === id ? { ...m, rating } : m)),
    }));
    get().recomputeUserDNA();

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("movies")
      .update({ rating })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useMovieStore] rateMovie sync hatası:"));
  },

  // ── DNA Analizi (Supabase önbelleği ile) ──────────────────────────────────

  analyzeMovieDNA: async (id, tmdbId, title) => {
    const supabase = getSupabaseClient();

    // 1. Önbellekte DNA var mı? (Gemini'ye gitmeden önce)
    const { data: cached } = await supabase
      .from("dna_profiles")
      .select("dna")
      .eq("media_type", "movie")
      .eq("external_id", String(tmdbId))
      .maybeSingle();

    if (cached?.dna) {
      const dna = cached.dna as MovieDNA;
      set((state) => ({
        movieLibrary: state.movieLibrary.map((m) => (m.id === id ? { ...m, dna } : m)),
      }));
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        supabase.from("movies").update({ dna }).eq("id", id).eq("user_id", session.user.id)
          .then(() => {});
      }
      get().recomputeUserDNA();
      return { success: true };
    }

    // 2. Gemini ile analiz et
    try {
      const res = await fetch("/api/movies/analyze-dna", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId, title }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { success: false, error: err.error || "DNA analizi başarısız." };
      }
      const { dna } = await res.json();

      set((state) => ({
        movieLibrary: state.movieLibrary.map((m) => (m.id === id ? { ...m, dna } : m)),
      }));

      // 3. DNA'yı önbelleğe yaz + movies tablosunu güncelle (arka planda)
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        Promise.all([
          supabase.from("dna_profiles").upsert({
            media_type: "movie",
            external_id: String(tmdbId),
            dna,
          }),
          supabase.from("movies").update({ dna }).eq("id", id).eq("user_id", session.user.id),
        ]).catch(() => {});
      }

      get().recomputeUserDNA();
      return { success: true };
    } catch {
      return { success: false, error: "Bağlantı hatası." };
    }
  },

  // ── Kullanıcı DNA'sını yeniden hesapla ────────────────────────────────────

  recomputeUserDNA: () => {
    const rated = get().movieLibrary.filter(
      (m) => m.status === "completed" && (m.rating ?? 0) >= 4 && m.dna
    );
    if (rated.length === 0) {
      set({ userMovieDNA: null });
      return;
    }
    const dnas = rated.map((m) => m.dna!);
    const dna: MovieDNA = {
      pacing: averageNumbers(dnas.map((d) => d.pacing)),
      mood: averageNumbers(dnas.map((d) => d.mood)),
      complexity: averageNumbers(dnas.map((d) => d.complexity)),
      visuality: averageNumbers(dnas.map((d) => d.visuality)),
      atmosphere: mostFrequent(dnas.map((d) => d.atmosphere)),
      themes: mostFrequent(dnas.map((d) => d.themes)),
      cinematography: mostFrequent(dnas.map((d) => d.cinematography)),
    };
    set({ userMovieDNA: dna });
  },

  // ── Keşfet kuyruğu (ephemeral — sadece bellek) ───────────────────────────

  setDiscoverQueue: (queue) => set({ discoverQueue: queue }),

  removeFromDiscoverQueue: (tmdbId) => {
    set((state) => ({
      discoverQueue: state.discoverQueue.filter((m) => m.tmdbId !== tmdbId),
      rejectedMovies: [...new Set([...(state.rejectedMovies ?? []), tmdbId])],
    }));
  },

  addFromDiscover: async (item) => {
    const movie: Omit<MovieItem, "id"> = {
      tmdbId: item.tmdbId,
      title: item.title,
      posterUrl: item.posterUrl,
      year: item.year,
      overview: item.overview,
      status: "backlog",
    };
    await get().addMovie(movie);
    get().removeFromDiscoverQueue(item.tmdbId);
  },
    }),
    {
      name: "kozmos-movies",
      partialize: (state) => ({
        movieLibrary: state.movieLibrary,
        userMovieDNA: state.userMovieDNA,
        rejectedMovies: state.rejectedMovies,
      }),
    }
  )
);
