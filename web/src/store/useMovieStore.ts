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
  /** User's own review text imported from Letterboxd (used to personalize DNA prompt) */
  userReview?: string;
  /** User's tags from Letterboxd diary */
  userTags?: string[];
  /** Names of user-curated lists this movie appears in */
  customLists?: string[];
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
  /** Farklı kullanıcıya geçişte (User A → User B) state'i temizler. Persist storage da silinir. */
  resetForNewUser: () => void;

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

  /** Bulk import from Letterboxd/external source */
  importMovies: (movies: Omit<MovieItem, "id">[]) => Promise<{ added: number; skipped: number }>;
  /** Auto-analyze DNA for top N movies by rating (default 10) */
  bulkAnalyzeDNA: (ids: string[], limit?: number) => Promise<void>;

  setDiscoverQueue: (queue: DiscoverMovieItem[]) => void;
  removeFromDiscoverQueue: (tmdbId: number) => void;
  addFromDiscover: (item: DiscoverMovieItem) => Promise<void>;
}

// ── Hesaplama yardımcıları ───────────────────────────────────────────────────

function averageNumbers(values: number[]): number {
  if (values.length === 0) return 5;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

/** Weighted average: rating 8-10 → weight 3, 6-7 → weight 2, 1-5 → weight 1 */
function weightedAverageNumbers(values: number[], weights: number[]): number {
  if (values.length === 0) return 5;
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) return averageNumbers(values);
  const weighted = values.reduce((sum, v, i) => sum + v * weights[i], 0);
  return Math.round((weighted / totalWeight) * 10) / 10;
}

/** Weighted frequency — higher-rated films contribute more to theme/atmosphere */
function weightedMostFrequent(arrays: string[][], weights: number[]): string[] {
  const freq: Record<string, number> = {};
  for (let i = 0; i < arrays.length; i++) {
    const w = weights[i] || 1;
    for (const val of arrays[i]) {
      freq[val] = (freq[val] || 0) + w;
    }
  }
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([val]) => val);
}

function ratingWeight(rating?: number): number {
  if (!rating) return 1;
  if (rating >= 9) return 4;
  if (rating >= 8) return 3;
  if (rating >= 7) return 2;
  if (rating >= 6) return 1.5;
  return 1;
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
  const userMeta = (row.user_meta as Record<string, unknown> | null) || null;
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
    userReview: userMeta?.userReview as string | undefined,
    userTags: userMeta?.userTags as string[] | undefined,
    customLists: userMeta?.customLists as string[] | undefined,
  };
}

function userMetaPayload(m: Pick<MovieItem, "userReview" | "userTags" | "customLists">) {
  const meta: Record<string, unknown> = {};
  if (m.userReview) meta.userReview = m.userReview;
  if (m.userTags && m.userTags.length > 0) meta.userTags = m.userTags;
  if (m.customLists && m.customLists.length > 0) meta.customLists = m.customLists;
  return Object.keys(meta).length > 0 ? meta : null;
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

  // ── Farklı kullanıcıya geçiş: önceki user'ın verisi sızmasın ─────────────
  resetForNewUser: () => {
    set({
      movieLibrary: [],
      userMovieDNA: null,
      discoverQueue: [],
      rejectedMovies: [],
      isHydrated: false,
    });
  },

  // ── Supabase'den yükle (merge: lokal-only öğeleri kaybetme) ────────────────
  loadFromSupabase: async (userId) => {
    const supabase = getSupabaseClient();
    // Postgrest default 1000 satır ile sınırlı — explicit yüksek limit
    const { data, error } = await supabase
      .from("movies")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5000);

    if (error) {
      console.error("[useMovieStore] loadFromSupabase hatası:", error.message, error);
      set({ isHydrated: true });
      return;
    }

    const remote: MovieItem[] = (data ?? []).map(rowToMovie);
    const local = get().movieLibrary;
    const remoteIds = new Set(remote.map((m) => m.tmdbId));

    // Local'de olup remote'da olmayan: henüz upload edilmemiş, koru ve upload et
    const localOnly = local.filter((m) => !remoteIds.has(m.tmdbId));

    // Merge: remote öncelikli (cross-device source of truth) + lokal-only
    const merged = [...remote, ...localOnly];
    set({ movieLibrary: merged, isHydrated: true });
    get().recomputeUserDNA();

    if (localOnly.length > 0) {
      // Lokal-only'leri chunk'lar halinde upload et
      const rows = localOnly.map((m) => ({
        id: m.id, user_id: userId, tmdb_id: m.tmdbId, title: m.title,
        poster_url: m.posterUrl, year: m.year, overview: m.overview,
        status: m.status, rating: m.rating ?? null, dna: m.dna ?? null,
        user_meta: userMetaPayload(m),
      }));
      const CHUNK = 50;
      let userMetaMissing = false;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
        const payload = userMetaMissing
          ? slice.map(({ user_meta: _, ...rest }) => rest)
          : slice;
        const { error: upErr } = await supabase.from("movies").upsert(payload);
        if (upErr) {
          if (/user_meta/i.test(upErr.message || "") && !userMetaMissing) {
            userMetaMissing = true;
            const fallback = slice.map(({ user_meta: _, ...rest }) => rest);
            const { error: e2 } = await supabase.from("movies").upsert(fallback);
            if (e2) console.error("[useMovieStore] localOnly upload (fallback):", e2.message);
          } else {
            console.error("[useMovieStore] localOnly upload hata:", upErr.message);
          }
        }
      }
    }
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
    const item = get().movieLibrary.find((m) => m.id === id);

    // Personalization signal — when the user has a review/rating/lists, we want a
    // user-tailored DNA (not the generic cached one). With signal, bypass cache.
    const userMeta = {
      userRating: item?.rating,
      userReview: item?.userReview,
      userTags: item?.userTags,
      customLists: item?.customLists,
    };
    const hasUserSignal = Boolean(
      userMeta.userRating || userMeta.userReview ||
      (userMeta.userTags && userMeta.userTags.length > 0) ||
      (userMeta.customLists && userMeta.customLists.length > 0)
    );

    // 1. Önbellekte DNA var mı? (yalnızca kullanıcı sinyali yoksa kullan)
    if (!hasUserSignal) {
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
    }

    // 2. Gemini ile analiz et (kullanıcı sinyali varsa eklenir)
    try {
      const res = await fetch("/api/movies/analyze-dna", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId, title, ...userMeta }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { success: false, error: err.error || "DNA analizi başarısız." };
      }
      const { dna } = await res.json();

      set((state) => ({
        movieLibrary: state.movieLibrary.map((m) => (m.id === id ? { ...m, dna } : m)),
      }));

      // 3. DNA'yı önbelleğe yaz (sadece kullanıcı sinyali yoksa — sinyalli DNA kişiseldir, paylaşılmaz)
      //    movies tablosunu her durumda güncelle
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const tasks: Promise<unknown>[] = [
          supabase.from("movies").update({ dna }).eq("id", id).eq("user_id", session.user.id),
        ];
        if (!hasUserSignal) {
          tasks.push(
            supabase.from("dna_profiles").upsert({
              media_type: "movie",
              external_id: String(tmdbId),
              dna,
            })
          );
        }
        Promise.all(tasks).catch(() => {});
      }

      get().recomputeUserDNA();
      return { success: true };
    } catch {
      return { success: false, error: "Bağlantı hatası." };
    }
  },

  // ── Kullanıcı DNA'sını yeniden hesapla ────────────────────────────────────

  recomputeUserDNA: () => {
    // On 10-point scale: include films rated >= 6 (was >= 4 on 5-point)
    const rated = get().movieLibrary.filter(
      (m) => m.status === "completed" && (m.rating ?? 0) >= 6 && m.dna
    );
    if (rated.length === 0) {
      set({ userMovieDNA: null });
      return;
    }
    const dnas = rated.map((m) => m.dna!);
    const weights = rated.map((m) => ratingWeight(m.rating));
    const dna: MovieDNA = {
      pacing: weightedAverageNumbers(dnas.map((d) => d.pacing), weights),
      mood: weightedAverageNumbers(dnas.map((d) => d.mood), weights),
      complexity: weightedAverageNumbers(dnas.map((d) => d.complexity), weights),
      visuality: weightedAverageNumbers(dnas.map((d) => d.visuality), weights),
      atmosphere: weightedMostFrequent(dnas.map((d) => d.atmosphere), weights),
      themes: weightedMostFrequent(dnas.map((d) => d.themes), weights),
      cinematography: weightedMostFrequent(dnas.map((d) => d.cinematography), weights),
    };
    set({ userMovieDNA: dna });
  },

  importMovies: async (movies) => {
    const existing = new Set(get().movieLibrary.map((m) => m.tmdbId));
    const toAdd = movies.filter((m) => !existing.has(m.tmdbId));
    if (toAdd.length === 0) return { added: 0, skipped: movies.length };

    const withIds: MovieItem[] = toAdd.map((m) => ({ ...m, id: uuidv4() }));

    // Optimistic update
    set((state) => ({ movieLibrary: [...withIds, ...state.movieLibrary] }));
    get().recomputeUserDNA();

    // Sync to Supabase in chunks (büyük batch'ler zaman aşımına uğruyor,
    // ve tek bir geçersiz satır tüm batch'i reddediyor).
    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      const userId = session.user.id;
      const rows = withIds.map((m) => ({
        id: m.id, user_id: userId, tmdb_id: m.tmdbId, title: m.title,
        poster_url: m.posterUrl, year: m.year, overview: m.overview,
        status: m.status, rating: m.rating ?? null, dna: m.dna ?? null,
        user_meta: userMetaPayload(m),
      }));

      const CHUNK = 50;
      let userMetaMissing = false;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
        const payload = userMetaMissing
          ? slice.map(({ user_meta: _, ...rest }) => rest)
          : slice;
        const { error } = await supabase.from("movies").upsert(payload);
        if (error) {
          if (/user_meta/i.test(error.message || "") && !userMetaMissing) {
            userMetaMissing = true;
            const fallback = slice.map(({ user_meta: _, ...rest }) => rest);
            const { error: err2 } = await supabase.from("movies").upsert(fallback);
            if (err2) {
              console.error("[useMovieStore] importMovies upsert hata (fallback):", err2.message, err2);
            }
          } else {
            console.error("[useMovieStore] importMovies upsert hata:", error.message, error);
          }
        }
      }
    }

    return { added: withIds.length, skipped: movies.length - withIds.length };
  },

  bulkAnalyzeDNA: async (ids, limit = 10) => {
    const library = get().movieLibrary;
    // Only analyze movies without DNA, sorted by rating desc, capped at limit
    const targets = ids
      .map((id) => library.find((m) => m.id === id))
      .filter((m): m is MovieItem => !!m && !m.dna)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, limit);

    for (const movie of targets) {
      await get().analyzeMovieDNA(movie.id, movie.tmdbId, movie.title);
      // Small delay to avoid Gemini rate limits
      await new Promise((r) => setTimeout(r, 600));
    }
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
