"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface SeriesDNA {
  pacing: number;         // 0-10
  mood: number;           // 0-10
  complexity: number;     // 0-10
  visuality: number;      // 0-10
  atmosphere: string[];   // ["Cyberpunk", "Claustrophobic"]
  themes: string[];       // ["Revenge", "Coming-of-age"]
  cinematography: string[]; // ["Handheld", "Neon"]
}

export interface SeriesItem {
  id: string;
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number;        // 1-5
  dna?: SeriesDNA;
}

export interface DiscoverSeriesItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
}

interface SeriesState {
  seriesLibrary: SeriesItem[];
  userSeriesDNA: SeriesDNA | null;
  discoverQueue: DiscoverSeriesItem[];
  rejectedSeries: number[];

  // Library actions
  addSeries: (series: Omit<SeriesItem, "id">) => void;
  removeSeries: (id: string) => void;
  updateSeriesStatus: (id: string, status: SeriesItem["status"]) => void;
  rateSeries: (id: string, rating: number) => void;

  // DNA actions
  analyzeSeriesDNA: (id: string, tmdbId: number, title: string) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  // Discovery
  setDiscoverQueue: (queue: DiscoverSeriesItem[]) => void;
  removeFromDiscoverQueue: (tmdbId: number) => void;
  addFromDiscover: (item: DiscoverSeriesItem) => void;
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

export const useSeriesStore = create<SeriesState>()(
  persist(
    (set, get) => ({
      seriesLibrary: [],
      userSeriesDNA: null,
      discoverQueue: [],
      rejectedSeries: [],

      addSeries: (series) => {
        const exists = get().seriesLibrary.some((m) => m.tmdbId === series.tmdbId);
        if (exists) return;
        set((state) => ({
          seriesLibrary: [{ ...series, id: uuidv4() }, ...state.seriesLibrary],
        }));
      },

      removeSeries: (id) => {
        set((state) => ({
          seriesLibrary: state.seriesLibrary.filter((m) => m.id !== id),
        }));
        get().recomputeUserDNA();
      },

      updateSeriesStatus: (id, status) => {
        set((state) => ({
          seriesLibrary: state.seriesLibrary.map((m) =>
            m.id === id ? { ...m, status } : m
          ),
        }));
      },

      rateSeries: (id, rating) => {
        set((state) => ({
          seriesLibrary: state.seriesLibrary.map((m) =>
            m.id === id ? { ...m, rating } : m
          ),
        }));
        get().recomputeUserDNA();
      },

      analyzeSeriesDNA: async (id, tmdbId, title) => {
        try {
          const res = await fetch("/api/series/analyze-dna", {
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
            seriesLibrary: state.seriesLibrary.map((m) =>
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
        const rated = get().seriesLibrary.filter(
          (m) => m.status === "completed" && (m.rating ?? 0) >= 4 && m.dna
        );
        if (rated.length === 0) {
          set({ userSeriesDNA: null });
          return;
        }
        const dnas = rated.map((m) => m.dna!);
        const dna: SeriesDNA = {
          pacing: averageNumbers(dnas.map((d) => d.pacing)),
          mood: averageNumbers(dnas.map((d) => d.mood)),
          complexity: averageNumbers(dnas.map((d) => d.complexity)),
          visuality: averageNumbers(dnas.map((d) => d.visuality)),
          atmosphere: mostFrequent(dnas.map((d) => d.atmosphere)),
          themes: mostFrequent(dnas.map((d) => d.themes)),
          cinematography: mostFrequent(dnas.map((d) => d.cinematography)),
        };
        set({ userSeriesDNA: dna });
      },

      setDiscoverQueue: (queue) => set({ discoverQueue: queue }),

      removeFromDiscoverQueue: (tmdbId) => {
        set((state) => ({
          discoverQueue: state.discoverQueue.filter((m) => m.tmdbId !== tmdbId),
          rejectedSeries: [...new Set([...(state.rejectedSeries || []), tmdbId])],
        }));
      },

      addFromDiscover: (item) => {
        const series: Omit<SeriesItem, "id"> = {
          tmdbId: item.tmdbId,
          title: item.title,
          posterUrl: item.posterUrl,
          year: item.year,
          overview: item.overview,
          status: "backlog",
        };
        get().addSeries(series);
        get().removeFromDiscoverQueue(item.tmdbId);
      },
    }),
    {
      name: "kozmos-series",
      partialize: (state) => ({
        seriesLibrary: state.seriesLibrary,
        userSeriesDNA: state.userSeriesDNA,
        discoverQueue: state.discoverQueue,
        rejectedSeries: state.rejectedSeries || [],
      }),
    }
  )
);
