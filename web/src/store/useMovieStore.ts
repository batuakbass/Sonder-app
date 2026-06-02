"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getSupabaseClient } from "@/lib/supabase";
import { logTelemetry } from "@/lib/telemetryClient";
import { dnaRatingWeight } from "@/lib/dna/ratingWeight";
import { PROMPT_VERSION } from "@/lib/prompts/dna/calibration";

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
  /** Wave 7 — extended axes (optional, 0-10) */
  dialogueDensity?: number;
  narrativeLinearity?: number;
  emotionalIntensity?: number;
  realismLevel?: number;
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
  /** T0: TMDB genre ID'leri — genre affinity ve negative profile için */
  genres?: number[];
  /** Gerçek IMDb puanı (backfill-external-ratings ile doldurulur) — arşiv IMDb sıralaması. */
  imdbRating?: number | null;
  /** MDBList birleşik puanı 0-100 (backfill ile doldurulur) — arşiv MDBList sıralaması. */
  mdblistScore?: number | null;
}

export interface DiscoverMovieItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
  /** Wave 17: recommendation source arm (for telemetry/bandit) */
  source?: string;
  /** Skor bileşen dökümü — series ile parite (RecommendationReasonModal'ı doldurur). */
  scoreBreakdown?: {
    embedding: number;
    person: number;
    crossDomain: number;
    cf: number;
    external: number;
    ai: number;
    novelty: number;
    qualityMultiplier: number;
    /** W19: Dönem uyum skoru (0-1). Opsiyonel. */
    decadeMatch?: number;
    /** W19: Platform uyum skoru (0 veya 1). Opsiyonel. */
    streamingMatch?: number;
    /** Faz 2: favori centroid katkısı. */
    favoritesMatch?: number;
  };
  /** Faz 2: kullanıcı-dostu uygunluk yüzdesi (0-100). */
  compatibility?: number;
  /** Faz 2: "neden" rozeti için ham sinyaller (0-1). */
  matchSignals?: {
    person: number;
    favoritesMatch: number;
    embedding: number;
    themeMatch: number;
    genreMatch: number;
  };
}

/** FAZ 2.async batch DNA analiz girdisi (id = MovieItem.id, store'da bul-güncelle için). */
export interface BatchAnalyzeItem {
  id: string;
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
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
    title: string,
    /** force=true → dna_profiles cache'ini bypass et, taze AI analizi yap */
    force?: boolean
  ) => Promise<{ success: boolean; error?: string }>;
  /**
   * FAZ 2.async: Toplu DNA analizi (Inngest job queue üzerinden).
   * 15'erli batch'ler halinde async endpoint'e gönderir, her batch için ayrı job
   * enqueue eder ve poll'lar. Sonuçtaki DNA'ları store'a yazar, Supabase'i ve
   * dna_profiles cache'ini günceller (cache yalnızca user signal yoksa).
   */
  analyzeMoviesDnaBatch: (
    items: BatchAnalyzeItem[],
    onProgress?: (processed: number, total: number) => void
  ) => Promise<{ success: number; failed: number; failedIds: number[] }>;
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

/**
 * İlk versiyonlarda Gemini parse hatası yüzünden eksik kaydedilmiş DNA'ları
 * tespit eder. Bu satırları cache hit kabul etmek yerine yeniden analiz tetikler.
 */
function isPartialBrokenMovieDna(dna: MovieDNA): boolean {
  const axes = [dna.pacing, dna.mood, dna.complexity, dna.visuality];
  const zeroCount = axes.filter((v) => v === 0 || v === undefined || v === null).length;
  const noTags =
    (!dna.atmosphere || dna.atmosphere.length === 0) &&
    (!dna.themes || dna.themes.length === 0) &&
    (!dna.cinematography || dna.cinematography.length === 0);
  return zeroCount >= 2 || noTags;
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
    genres: Array.isArray(row.genres) ? (row.genres as number[]) : undefined,
    imdbRating: row.imdb_rating != null ? Number(row.imdb_rating) : null,
    mdblistScore: row.mdblist_score != null ? Number(row.mdblist_score) : null,
  };
}

/** Worker'ın döndürdüğü ham DNA objesini MovieDNA'ya güvenli şekilde dönüştürür. */
function coerceMovieDNA(raw: unknown): MovieDNA | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fallback: number): number =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const optNum = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  const arr = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    pacing: num(r.pacing, 5),
    mood: num(r.mood, 5),
    complexity: num(r.complexity, 5),
    visuality: num(r.visuality, 5),
    atmosphere: arr(r.atmosphere),
    themes: arr(r.themes),
    cinematography: arr(r.cinematography),
    dialogueDensity: optNum(r.dialogueDensity),
    narrativeLinearity: optNum(r.narrativeLinearity),
    emotionalIntensity: optNum(r.emotionalIntensity),
    realismLevel: optNum(r.realismLevel),
  };
}

/** Bir diziyi N boyutlu chunk'lara böler. */
function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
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

    // Telemetri: completed → saved
    if (status === "completed") {
      const movie = get().movieLibrary.find((m) => m.id === id);
      if (movie) {
        void logTelemetry({ scope: "movie", extId: String(movie.tmdbId), action: "saved" });
      }
    }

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

    // Telemetri: her rating → clicked; 8+ → loved
    const movie = get().movieLibrary.find((m) => m.id === id);
    if (movie) {
      const extId = String(movie.tmdbId);
      void logTelemetry({ scope: "movie", extId, action: "clicked", metadata: { rating } });
      if (rating >= 8) {
        void logTelemetry({ scope: "movie", extId, action: "loved", metadata: { rating } });
      }
    }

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

  analyzeMovieDNA: async (id, tmdbId, title, force = false) => {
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

    // 1. Önbellekte DNA var mı? (yalnızca kullanıcı sinyali yoksa VE force=false ise kullan)
    if (!hasUserSignal && !force) {
      const { data: cached } = await supabase
        .from("dna_profiles")
        .select("dna")
        .eq("media_type", "movie")
        .eq("external_id", String(tmdbId))
        .eq("prompt_version", PROMPT_VERSION) // yalnız güncel prompt sürümü; eski/NULL → yeniden analiz
        .maybeSingle();

      if (cached?.dna && !isPartialBrokenMovieDna(cached.dna as MovieDNA)) {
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
              prompt_version: PROMPT_VERSION,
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
    const weights = rated.map((m) => dnaRatingWeight(m.rating));

    const validDialogue = dnas.map((d) => d.dialogueDensity).filter((v): v is number => typeof v === "number" && !isNaN(v));
    const validNarrative = dnas.map((d) => d.narrativeLinearity).filter((v): v is number => typeof v === "number" && !isNaN(v));
    const validEmotional = dnas.map((d) => d.emotionalIntensity).filter((v): v is number => typeof v === "number" && !isNaN(v));
    const validRealism = dnas.map((d) => d.realismLevel).filter((v): v is number => typeof v === "number" && !isNaN(v));

    const dna: MovieDNA = {
      pacing: weightedAverageNumbers(dnas.map((d) => d.pacing), weights),
      mood: weightedAverageNumbers(dnas.map((d) => d.mood), weights),
      complexity: weightedAverageNumbers(dnas.map((d) => d.complexity), weights),
      visuality: weightedAverageNumbers(dnas.map((d) => d.visuality), weights),
      atmosphere: weightedMostFrequent(dnas.map((d) => d.atmosphere), weights),
      themes: weightedMostFrequent(dnas.map((d) => d.themes), weights),
      cinematography: weightedMostFrequent(dnas.map((d) => d.cinematography), weights),
      dialogueDensity: validDialogue.length > 0
        ? weightedAverageNumbers(dnas.map((d) => d.dialogueDensity ?? 5), weights)
        : undefined,
      narrativeLinearity: validNarrative.length > 0
        ? weightedAverageNumbers(dnas.map((d) => d.narrativeLinearity ?? 5), weights)
        : undefined,
      emotionalIntensity: validEmotional.length > 0
        ? weightedAverageNumbers(dnas.map((d) => d.emotionalIntensity ?? 5), weights)
        : undefined,
      realismLevel: validRealism.length > 0
        ? weightedAverageNumbers(dnas.map((d) => d.realismLevel ?? 5), weights)
        : undefined,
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

    // Arka plan onboarding refresh — yeni item'lar için embedding pipeline'ını tetikle
    fetch("/api/onboarding/refresh", { method: "POST", credentials: "include" }).catch(() => {});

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

  // ── FAZ 2.async: Toplu DNA (Inngest job queue) ────────────────────────────
  analyzeMoviesDnaBatch: async (items, onProgress) => {
    if (items.length === 0) return { success: 0, failed: 0, failedIds: [] };

    // 15'erli grup (worker da 15 cap'liyor — overhead'siz)
    const BATCH_SIZE = 15;
    const POLL_INTERVAL_MS = 2000;
    const TIMEOUT_MS = 5 * 60 * 1000;
    const groups = chunkArray(items, BATCH_SIZE);

    const supabase = getSupabaseClient();
    let totalSuccess = 0;
    let totalFailed = 0;
    const allFailedIds: number[] = [];
    let processedSoFar = 0;
    const totalRequested = items.length;

    interface JobPollResult {
      dnas?: Record<string, unknown>;
      failedIds?: number[];
      processed?: number;
      requested?: number;
    }

    for (const group of groups) {
      // 1) Enqueue
      let jobId: string | null = null;
      try {
        const enqueueRes = await fetch("/api/movies/analyze-dna-batch-async", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: group.map((it) => ({
              tmdbId: it.tmdbId,
              title: it.title,
              userRating: it.userRating,
              userReview: it.userReview,
              userTags: it.userTags,
              customLists: it.customLists,
            })),
          }),
        });
        if (!enqueueRes.ok) {
          totalFailed += group.length;
          allFailedIds.push(...group.map((g) => g.tmdbId));
          processedSoFar += group.length;
          onProgress?.(processedSoFar, totalRequested);
          continue;
        }
        const enqueueData = (await enqueueRes.json()) as { jobId: string };
        jobId = enqueueData.jobId;
      } catch {
        totalFailed += group.length;
        allFailedIds.push(...group.map((g) => g.tmdbId));
        processedSoFar += group.length;
        onProgress?.(processedSoFar, totalRequested);
        continue;
      }

      // 2) Poll
      const started = Date.now();
      let finalResult: JobPollResult | null = null;
      let jobFailed = false;
      try {
        // Worker pickup için kısa bir gecikme
        await new Promise((r) => setTimeout(r, 500));

        // eslint-disable-next-line no-constant-condition
        while (true) {
          if (Date.now() - started > TIMEOUT_MS) {
            jobFailed = true;
            break;
          }
          let pollRes: Response;
          try {
            pollRes = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
              method: "GET",
              cache: "no-store",
            });
          } catch {
            await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
            continue;
          }
          if (!pollRes.ok) {
            if (pollRes.status === 404 || pollRes.status === 403 || pollRes.status === 401) {
              jobFailed = true;
              break;
            }
            await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
            continue;
          }
          const pollData = (await pollRes.json()) as {
            status: "queued" | "running" | "completed" | "failed";
            result: JobPollResult | null;
          };

          // Inkremental progress: bu grubun içindeki processed sayısını ekle
          const groupProcessed = pollData.result?.processed ?? 0;
          onProgress?.(processedSoFar + groupProcessed, totalRequested);

          if (pollData.status === "completed") {
            finalResult = pollData.result ?? { dnas: {}, failedIds: [], processed: 0, requested: group.length };
            break;
          }
          if (pollData.status === "failed") {
            jobFailed = true;
            break;
          }
          await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        }
      } catch {
        jobFailed = true;
      }

      if (jobFailed || !finalResult) {
        totalFailed += group.length;
        allFailedIds.push(...group.map((g) => g.tmdbId));
        processedSoFar += group.length;
        onProgress?.(processedSoFar, totalRequested);
        continue;
      }

      // 3) Sonuçları işle: store + Supabase update + dna_profiles cache
      const dnasMap = finalResult.dnas ?? {};
      const failedIds = new Set(finalResult.failedIds ?? []);

      const updates: { id: string; tmdbId: number; dna: MovieDNA; hasUserSignal: boolean }[] = [];
      for (const item of group) {
        if (failedIds.has(item.tmdbId)) continue;
        const rawDna = dnasMap[String(item.tmdbId)];
        const dna = coerceMovieDNA(rawDna);
        if (!dna) {
          failedIds.add(item.tmdbId);
          continue;
        }
        const hasUserSignal = Boolean(
          item.userRating ||
          item.userReview ||
          (item.userTags && item.userTags.length > 0) ||
          (item.customLists && item.customLists.length > 0)
        );
        updates.push({ id: item.id, tmdbId: item.tmdbId, dna, hasUserSignal });
      }

      // Store: tek set ile tüm güncellemeleri uygula
      if (updates.length > 0) {
        const updateById = new Map(updates.map((u) => [u.id, u.dna]));
        set((state) => ({
          movieLibrary: state.movieLibrary.map((m) => {
            const dna = updateById.get(m.id);
            return dna ? { ...m, dna } : m;
          }),
        }));
      }

      // Supabase: movies tablosu + cache (sadece signal-less item'lar için)
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const tasks: Promise<unknown>[] = [];
          for (const u of updates) {
            tasks.push(
              supabase.from("movies").update({ dna: u.dna }).eq("id", u.id).eq("user_id", session.user.id)
            );
          }
          const cacheRows = updates
            .filter((u) => !u.hasUserSignal)
            .map((u) => ({
              media_type: "movie",
              external_id: String(u.tmdbId),
              dna: u.dna,
              prompt_version: PROMPT_VERSION,
            }));
          if (cacheRows.length > 0) {
            tasks.push(supabase.from("dna_profiles").upsert(cacheRows));
          }
          await Promise.all(tasks).catch(() => {});
        }
      } catch {
        // Supabase yazma hatası kullanıcıyı bloklamaz; store yine de güncel.
      }

      const groupSuccess = updates.length;
      const groupFailed = group.length - groupSuccess;
      totalSuccess += groupSuccess;
      totalFailed += groupFailed;
      for (const item of group) {
        if (failedIds.has(item.tmdbId)) allFailedIds.push(item.tmdbId);
      }

      processedSoFar += group.length;
      onProgress?.(processedSoFar, totalRequested);
    }

    // Tüm gruplar bittikten sonra kullanıcı DNA'sını yeniden hesapla
    get().recomputeUserDNA();

    return { success: totalSuccess, failed: totalFailed, failedIds: allFailedIds };
  },

  // ── Keşfet kuyruğu (ephemeral — sadece bellek) ───────────────────────────

  setDiscoverQueue: (queue) => set({ discoverQueue: queue }),

  removeFromDiscoverQueue: (tmdbId) => {
    set((state) => ({
      discoverQueue: state.discoverQueue.filter((m) => m.tmdbId !== tmdbId),
      rejectedMovies: [...new Set([...(state.rejectedMovies ?? []), tmdbId])],
    }));
    // W21: fire-and-forget shown_recommendations dismiss (Wave 17 entegrasyonu)
    const supabase = getSupabaseClient();
    supabase.auth.getSession().then((res: { data: { session: { user?: { id?: string } } | null } }) => {
      const userId = res.data.session?.user?.id;
      if (!userId) return;
      supabase
        .from("shown_recommendations")
        .update({ user_dismissed: true })
        .eq("user_id", userId)
        .eq("scope", "movies")
        .eq("ext_id", String(tmdbId))
        .then(() => {});
    });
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
