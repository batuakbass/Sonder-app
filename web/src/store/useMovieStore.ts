"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface MovieDNA {
  pacing: number;         // 0-10
  mood: number;           // 0-10
  complexity: number;     // 0-10
  visuality: number;      // 0-10
  atmosphere: string[];   // ["Cyberpunk", "Claustrophobic"]
  themes: string[];       // ["Revenge", "Coming-of-age"]
  cinematography: string[]; // ["Handheld", "Neon"]
}

export interface MovieItem {
  id: string;
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number;        // 1-5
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

  // Library actions
  addMovie: (movie: Omit<MovieItem, "id">) => void;
  removeMovie: (id: string) => void;
  updateMovieStatus: (id: string, status: MovieItem["status"]) => void;
  rateMovie: (id: string, rating: number) => void;

  // DNA actions
  analyzeMovieDNA: (id: string, tmdbId: number, title: string) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  // Discovery
  setDiscoverQueue: (queue: DiscoverMovieItem[]) => void;
  removeFromDiscoverQueue: (tmdbId: number) => void;
  addFromDiscover: (item: DiscoverMovieItem) => void;
}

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

export const useMovieStore = create<MovieState>()(
  persist(
    (set, get) => ({
      movieLibrary: [],
      userMovieDNA: null,
      discoverQueue: [],
      rejectedMovies: [],

      addMovie: (movie) => {
        const exists = get().movieLibrary.some((m) => m.tmdbId === movie.tmdbId);
        if (exists) return;
        set((state) => ({
          movieLibrary: [{ ...movie, id: uuidv4() }, ...state.movieLibrary],
        }));
      },

      removeMovie: (id) => {
        set((state) => ({
          movieLibrary: state.movieLibrary.filter((m) => m.id !== id),
        }));
        get().recomputeUserDNA();
      },

      updateMovieStatus: (id, status) => {
        set((state) => ({
          movieLibrary: state.movieLibrary.map((m) =>
            m.id === id ? { ...m, status } : m
          ),
        }));
      },

      rateMovie: (id, rating) => {
        set((state) => ({
          movieLibrary: state.movieLibrary.map((m) =>
            m.id === id ? { ...m, rating } : m
          ),
        }));
        get().recomputeUserDNA();
      },

      analyzeMovieDNA: async (id, tmdbId, title) => {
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
            movieLibrary: state.movieLibrary.map((m) =>
              m.id === id ? { ...m, dna } : m
            ),
          }));
          get().recomputeUserDNA();
          return { success: true };
        } catch {
          return { success: false, error: "Bağlantı hatası." };
        }
      },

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

      setDiscoverQueue: (queue) => set({ discoverQueue: queue }),

      removeFromDiscoverQueue: (tmdbId) => {
        set((state) => ({
          discoverQueue: state.discoverQueue.filter((m) => m.tmdbId !== tmdbId),
          rejectedMovies: [...new Set([...(state.rejectedMovies || []), tmdbId])],
        }));
      },

      addFromDiscover: (item) => {
        const movie: Omit<MovieItem, "id"> = {
          tmdbId: item.tmdbId,
          title: item.title,
          posterUrl: item.posterUrl,
          year: item.year,
          overview: item.overview,
          status: "backlog",
        };
        get().addMovie(movie);
        get().removeFromDiscoverQueue(item.tmdbId);
      },
    }),
    {
      name: "kozmos-movies",
      partialize: (state) => ({
        movieLibrary: state.movieLibrary,
        userMovieDNA: state.userMovieDNA,
        discoverQueue: state.discoverQueue,
        rejectedMovies: state.rejectedMovies || [],
      }),
    }
  )
);
