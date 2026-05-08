"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getSupabaseClient } from "@/lib/supabase";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface SeriesDNA {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
  atmosphere: string[];
  themes: string[];
  cinematography: string[];
}

export interface SeriesItem {
  id: string;
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number;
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
  isHydrated: boolean;

  loadFromSupabase: (userId: string) => Promise<void>;

  addSeries: (series: Omit<SeriesItem, "id">) => Promise<void>;
  removeSeries: (id: string) => Promise<void>;
  updateSeriesStatus: (id: string, status: SeriesItem["status"]) => Promise<void>;
  rateSeries: (id: string, rating: number) => Promise<void>;

  analyzeSeriesDNA: (
    id: string,
    tmdbId: number,
    title: string
  ) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  setDiscoverQueue: (queue: DiscoverSeriesItem[]) => void;
  removeFromDiscoverQueue: (tmdbId: number) => void;
  addFromDiscover: (item: DiscoverSeriesItem) => Promise<void>;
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

function rowToSeries(row: Record<string, unknown>): SeriesItem {
  return {
    id: row.id as string,
    tmdbId: row.tmdb_id as number,
    title: row.title as string,
    posterUrl: (row.poster_url as string) ?? "",
    year: (row.year as string) ?? "",
    overview: (row.overview as string) ?? "",
    status: (row.status as SeriesItem["status"]) ?? "backlog",
    rating: row.rating != null ? (row.rating as number) : undefined,
    dna: row.dna != null ? (row.dna as SeriesDNA) : undefined,
  };
}

export const useSeriesStore = create<SeriesState>()(
  persist(
    (set, get) => ({
  seriesLibrary: [],
  userSeriesDNA: null,
  discoverQueue: [],
  rejectedSeries: [],
  isHydrated: false,

  loadFromSupabase: async (userId) => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("series")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[useSeriesStore] loadFromSupabase hatası:", error.message);
      set({ isHydrated: true });
      return;
    }

    if (!data?.length) {
      set({ isHydrated: true });
      const local = get().seriesLibrary;
      if (local.length > 0) {
        local.forEach((s) => {
          supabase.from("series").upsert({
            id: s.id, user_id: userId, tmdb_id: s.tmdbId, title: s.title,
            poster_url: s.posterUrl, year: s.year, overview: s.overview,
            status: s.status, rating: s.rating ?? null, dna: s.dna ?? null,
          }).then(undefined, () => {});
        });
      }
      return;
    }

    const series = data.map(rowToSeries);
    set({ seriesLibrary: series, isHydrated: true });
    get().recomputeUserDNA();
  },

  addSeries: async (series) => {
    const exists = get().seriesLibrary.some((m) => m.tmdbId === series.tmdbId);
    if (exists) return;

    const newSeries: SeriesItem = { ...series, id: uuidv4() };
    set((state) => ({ seriesLibrary: [newSeries, ...state.seriesLibrary] }));

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("series")
      .upsert({
        id: newSeries.id,
        user_id: session.user.id,
        tmdb_id: series.tmdbId,
        title: series.title,
        poster_url: series.posterUrl,
        year: series.year,
        overview: series.overview,
        status: series.status,
        rating: series.rating ?? null,
        dna: series.dna ?? null,
      })
      .then(undefined, () => console.error("[useSeriesStore] addSeries sync hatası:"));
  },

  removeSeries: async (id) => {
    set((state) => ({ seriesLibrary: state.seriesLibrary.filter((m) => m.id !== id) }));
    get().recomputeUserDNA();

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("series")
      .delete()
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useSeriesStore] removeSeries sync hatası:"));
  },

  updateSeriesStatus: async (id, status) => {
    set((state) => ({
      seriesLibrary: state.seriesLibrary.map((m) => (m.id === id ? { ...m, status } : m)),
    }));

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("series")
      .update({ status })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useSeriesStore] updateStatus sync hatası:"));
  },

  rateSeries: async (id, rating) => {
    set((state) => ({
      seriesLibrary: state.seriesLibrary.map((m) => (m.id === id ? { ...m, rating } : m)),
    }));
    get().recomputeUserDNA();

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("series")
      .update({ rating })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useSeriesStore] rateSeries sync hatası:"));
  },

  analyzeSeriesDNA: async (id, tmdbId, title) => {
    const supabase = getSupabaseClient();

    const { data: cached } = await supabase
      .from("dna_profiles")
      .select("dna")
      .eq("media_type", "series")
      .eq("external_id", String(tmdbId))
      .maybeSingle();

    if (cached?.dna) {
      const dna = cached.dna as SeriesDNA;
      set((state) => ({
        seriesLibrary: state.seriesLibrary.map((m) => (m.id === id ? { ...m, dna } : m)),
      }));
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        supabase.from("series").update({ dna }).eq("id", id).eq("user_id", session.user.id)
          .then(() => {});
      }
      get().recomputeUserDNA();
      return { success: true };
    }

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
        seriesLibrary: state.seriesLibrary.map((m) => (m.id === id ? { ...m, dna } : m)),
      }));

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        Promise.all([
          supabase.from("dna_profiles").upsert({
            media_type: "series",
            external_id: String(tmdbId),
            dna,
          }),
          supabase.from("series").update({ dna }).eq("id", id).eq("user_id", session.user.id),
        ]).catch(() => {});
      }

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
      rejectedSeries: [...new Set([...(state.rejectedSeries ?? []), tmdbId])],
    }));
  },

  addFromDiscover: async (item) => {
    const series: Omit<SeriesItem, "id"> = {
      tmdbId: item.tmdbId,
      title: item.title,
      posterUrl: item.posterUrl,
      year: item.year,
      overview: item.overview,
      status: "backlog",
    };
    await get().addSeries(series);
    get().removeFromDiscoverQueue(item.tmdbId);
  },
    }),
    {
      name: "kozmos-series",
      partialize: (state) => ({
        seriesLibrary: state.seriesLibrary,
        userSeriesDNA: state.userSeriesDNA,
        rejectedSeries: state.rejectedSeries,
      }),
    }
  )
);
