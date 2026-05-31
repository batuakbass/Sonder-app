import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// ── Shared server client (read-only) ─────────────────────────────────────────
async function makeSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll() {},
      },
    }
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export interface PersonOverlap {
  watchedMovies: Array<{ tmdbId: number; userRating: number | null; title: string | null }>;
  watchedSeries: Array<{ tmdbId: number; userRating: number | null; title: string | null }>;
  watchedCount: number;
  avgUserRating: number | null;
  topRatedWork: {
    tmdbId: number;
    scope: "movies" | "series";
    rating: number;
    title: string | null;
  } | null;
}

/**
 * Kullanıcının `movies` + `series` tablolarındaki kişisel kütüphanesinde
 * verilen TMDB ID listeleriyle örtüşen kayıtları çeker.
 *
 * "İzlenen" tanımı: status === 'completed' (backlog / in_progress sayılmaz).
 */
export async function getUserPersonOverlap(
  userId: string,
  movieTmdbIds: number[],
  seriesTmdbIds: number[],
): Promise<PersonOverlap> {
  const empty: PersonOverlap = {
    watchedMovies: [],
    watchedSeries: [],
    watchedCount: 0,
    avgUserRating: null,
    topRatedWork: null,
  };

  const movies = dedupe(movieTmdbIds).slice(0, 300);
  const series = dedupe(seriesTmdbIds).slice(0, 300);
  if (movies.length === 0 && series.length === 0) return empty;

  const supabase = await makeSupabase();

  const [moviesRes, seriesRes] = await Promise.all([
    movies.length > 0
      ? supabase
          .from("movies")
          .select("tmdb_id, rating, status, title")
          .eq("user_id", userId)
          .eq("status", "completed")
          .in("tmdb_id", movies)
      : Promise.resolve({ data: [], error: null }),
    series.length > 0
      ? supabase
          .from("series")
          .select("tmdb_id, rating, status, title")
          .eq("user_id", userId)
          .eq("status", "completed")
          .in("tmdb_id", series)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (moviesRes.error || seriesRes.error) return empty;

  const movieRows = (moviesRes.data ?? []) as Array<{
    tmdb_id: number;
    rating: number | null;
    status: string;
    title: string | null;
  }>;
  const seriesRows = (seriesRes.data ?? []) as Array<{
    tmdb_id: number;
    rating: number | null;
    status: string;
    title: string | null;
  }>;

  const watchedMovies = movieRows.map((r) => ({
    tmdbId: r.tmdb_id,
    userRating: r.rating,
    title: r.title,
  }));
  const watchedSeries = seriesRows.map((r) => ({
    tmdbId: r.tmdb_id,
    userRating: r.rating,
    title: r.title,
  }));

  const ratings = [...movieRows, ...seriesRows]
    .map((r) => r.rating)
    .filter((v): v is number => v !== null);

  const avgUserRating =
    ratings.length > 0
      ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
      : null;

  let topRatedWork: PersonOverlap["topRatedWork"] = null;
  for (const r of movieRows) {
    if (r.rating !== null && (topRatedWork === null || r.rating > topRatedWork.rating)) {
      topRatedWork = { tmdbId: r.tmdb_id, scope: "movies", rating: r.rating, title: r.title };
    }
  }
  for (const r of seriesRows) {
    if (r.rating !== null && (topRatedWork === null || r.rating > topRatedWork.rating)) {
      topRatedWork = { tmdbId: r.tmdb_id, scope: "series", rating: r.rating, title: r.title };
    }
  }

  return {
    watchedMovies,
    watchedSeries,
    watchedCount: watchedMovies.length + watchedSeries.length,
    avgUserRating,
    topRatedWork,
  };
}

function dedupe(arr: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of arr) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────

/** Bir eksende kişi imzası ile kullanıcı radarının farkı (bilinç katmanı için). */
export interface PersonAxisDelta {
  axis: string;
  label: string;
  personValue: number;   // 0-10 — bu yönetmen/oyuncunun imzası
  userValue: number;     // 0-10 — kullanıcının ortalama zevki
  delta: number;         // personValue - userValue (işaretli)
}

export interface PersonDnaAffinity {
  hasSignature: boolean;
  matchPercent: number | null;
  /** Eksen bazında fark — |delta| azalan sırada. UI "şu yönde farklı" der. */
  breakdown: PersonAxisDelta[];
  /** Karşılaştırmada kullanılan ortak eksen sayısı (güven göstergesi). */
  sharedAxisCount: number;
  /**
   * Kırılımın hangi tabana göre hesaplandığı:
   *   - "favorites": kullanıcının 4 favorisinin centroid'i (#6 — daha kişisel)
   *   - "taste"    : kullanıcının genel zevk radarı (fallback)
   */
  breakdownBaseline: "favorites" | "taste";
}

/** Bir imza ile baz eksenleri arasında eksen-bazlı fark üretir. */
function computeAxisDeltas(
  sig: Record<string, unknown>,
  baseline: Record<string, unknown>,
): { breakdown: PersonAxisDelta[]; sumAbsDiff: number } {
  const breakdown: PersonAxisDelta[] = [];
  let sumAbsDiff = 0;
  for (const { key, label } of AXIS_META) {
    const p = sig[key];
    const u = baseline[key];
    if (typeof p !== "number" || typeof u !== "number") continue;
    const delta = +(p - u).toFixed(2);
    breakdown.push({ axis: key, label, personValue: p, userValue: u, delta });
    sumAbsDiff += Math.abs(delta);
  }
  breakdown.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { breakdown, sumAbsDiff };
}

// 8 eksen + Türkçe etiketler — DnaInsightCard AXIS_LABELS ile birebir aynı.
const AXIS_META: Array<{ key: string; label: string }> = [
  { key: "pacing", label: "Tempo" },
  { key: "mood", label: "Duygusal Pozitiflik" },
  { key: "complexity", label: "Karmaşıklık" },
  { key: "visuality", label: "Görsellik" },
  { key: "dialogueDensity", label: "Diyalog Yoğunluğu" },
  { key: "narrativeLinearity", label: "Kronoloji" },
  { key: "emotionalIntensity", label: "Duygusal Yoğunluk" },
  { key: "realismLevel", label: "Gerçekçilik" },
];

const EMPTY_AFFINITY: PersonDnaAffinity = {
  hasSignature: false,
  matchPercent: null,
  breakdown: [],
  sharedAxisCount: 0,
  breakdownBaseline: "taste",
};

/**
 * Bir yönetmen/oyuncunun DNA imzası ile kullanıcının (scope'a özel) zevk
 * radarı arasındaki uyumu hesaplar.
 *
 * 2026-05-31 (Task D) — önceki sürümdeki şema hataları düzeltildi:
 *   - tablo  person_signature   → person_signatures (çoğul)
 *   - kolon  person_ext_id      → ext_id
 *   - filtre ["director","artist"] → ["director","actor"]  ("artist" müzik)
 *   - kaynak user_aggregate_dna.axes (hiç yazılmıyor) → user_profile_cache.radar_axes
 *
 * Eşleşme yöntemi cosine yerine eksen-bazlı mesafedir: pozitif 0-10 ölçeğinde
 * cosine her zaman ~%98 verip ayırt etmiyordu. Artık ortalama mutlak fark
 * kullanılır (0 fark → %100, 10 fark → %0) ve eksen kırılımı UI'a döner.
 */
export async function getPersonDnaAffinity(
  userId: string,
  personExtId: string,
  scope: "movies" | "series",
  /**
   * #6 — verilirse kırılım (breakdown) bu favori-centroid'ine göre hesaplanır
   * ("yönetmenin senin favorilerine göre farkı"). matchPercent yine genel zevk
   * radarına göre kalır (4 favoriden daha sağlam taban). Yoksa kırılım da
   * radara göre yapılır.
   */
  favoritesCentroid?: Record<string, number> | null,
): Promise<PersonDnaAffinity> {
  const supabase = await makeSupabase();

  const [sigResult, dnaResult] = await Promise.all([
    supabase
      .from("person_signatures")
      .select("signature")
      .eq("ext_id", personExtId)
      .in("person_type", ["director", "actor"])
      .maybeSingle(),
    supabase
      .from("user_profile_cache")
      .select("radar_axes")
      .eq("user_id", userId)
      .eq("scope", scope)
      .maybeSingle(),
  ]);

  if (!sigResult.data?.signature) return EMPTY_AFFINITY;
  if (!dnaResult.data?.radar_axes) {
    return { hasSignature: true, matchPercent: null, breakdown: [], sharedAxisCount: 0, breakdownBaseline: "taste" };
  }

  const sig = sigResult.data.signature as Record<string, unknown>;
  const axes = dnaResult.data.radar_axes as Record<string, unknown>;

  // matchPercent: her zaman genel zevk radarına göre (sağlam taban).
  const taste = computeAxisDeltas(sig, axes);
  const sharedAxisCount = taste.breakdown.length;
  if (sharedAxisCount < 2) {
    return { hasSignature: true, matchPercent: null, breakdown: [], sharedAxisCount, breakdownBaseline: "taste" };
  }
  const meanAbsDiff = taste.sumAbsDiff / sharedAxisCount;
  const matchPercent = Math.max(0, Math.min(100, Math.round((1 - meanAbsDiff / 10) * 100)));

  // Kırılım tabanı: favori-centroid varsa ve ≥2 ortak eksen üretiyorsa onu kullan.
  let breakdown = taste.breakdown;
  let breakdownBaseline: "favorites" | "taste" = "taste";
  if (favoritesCentroid) {
    const fav = computeAxisDeltas(sig, favoritesCentroid);
    if (fav.breakdown.length >= 2) {
      breakdown = fav.breakdown;
      breakdownBaseline = "favorites";
    }
  }

  return { hasSignature: true, matchPercent, breakdown, sharedAxisCount, breakdownBaseline };
}
