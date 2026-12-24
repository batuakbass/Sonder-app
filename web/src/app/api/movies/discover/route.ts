import { NextRequest, NextResponse } from "next/server";
import type { MovieDNA } from "@/store/useMovieStore";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getMovieRecommendations, getMovieSimilar, getTmdbDiscover, type TmdbItem } from "@/lib/external/tmdb";
import { getUserTopKeywords } from "@/lib/recommender/keywordExtraction";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";
import { logRecommendationEventsBatch, type RecSource } from "@/lib/telemetry/recommendation";
import { assignVariant } from "@/lib/experiments";
import { rankDiscoverCandidates, type DiscoverCandidate, type DiscoverFilters, type ScoreBreakdown } from "@/lib/recommender/discoverPipeline";
import { getTraktRelatedByTmdbId, getTraktTrendingMovies, getTraktPopularMovies, type TraktMovie } from "@/lib/external/trakt";
import { getOmdbBySearch } from "@/lib/external/omdb";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  fetchPersonDrivenMovieCandidates,
  fetchCfDrivenMovieCandidates,
  fetchEmbeddingKnnMovieCandidates,
  fetchCrossDomainMovieCandidates,
  fetchDbThematicCandidates,
  fetchKeywordGateCandidates,
  type DerivedCandidate,
} from "@/lib/recommender/candidateSources";
import { buildUserTasteProfile } from "@/lib/recommender/userTasteProfile";
import { buildDiscoverPromptV2 } from "@/lib/recommender/geminiPromptBuilder";
import { fetchPersonalizedDiscover } from "@/lib/recommender/personalizedDiscover";
import { generateWhySignals, coldStartExplanation } from "@/lib/recommender/explainability";

export const maxDuration = 55;
// HMR-bust: force recompile (scoring fixes)
const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

// FAZ 6-A: "trakt-related" kaynağı eklendi.
interface DiscoverResponseMovie {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
  source:
    | "gemini"
    | "tmdb-recs"
    | "tmdb-similar"
    | "trakt-related"
    | "tmdb-discover-keywords"
    | "trakt-trending"
    | "trakt-popular"
    // 2026-05: kullanıcı verisi tabanlı aday kaynakları
    | "person-driven"
    | "cf-neighbors"
    | "embedding-knn"
    | "cross-domain"
    | "db-thematic"
    | "keyword-gate";
  /** Wave 22: movies parity — skor bileşen dökümü */
  scoreBreakdown?: ScoreBreakdown;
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
  /** T10: TMDB genre ID'leri — genre affinity ve negative profile için */
  genre_ids?: number[];
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  qualityBoost?: number;
  whySignals?: import("@/lib/recommender/explainability").WhySignal[];
}

type DiscoverBody = {
  userDNA: MovieDNA | null;
  favoriteMovies: string[];
  // FAZ 1.6: TMDB recs/similar seed olarak kullanılır (en çok 5 alınır).
  favoriteTmdbIds?: number[];
  excludeTmdbIds: number[];
  // Wave 10: opsiyonel filter/sort
  filters?: DiscoverFilters;
};

async function fetchJson(url: string) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  return res.json();
}

function tmdbToMovie(
  item: TmdbItem,
  reason: string,
  source: DiscoverResponseMovie["source"]
): DiscoverResponseMovie | null {
  if (!item.poster_path) return null;
  return {
    tmdbId: item.id,
    title: item.title,
    posterUrl: `${TMDB_IMG}${item.poster_path}`,
    year: (item.release_date || "")?.split("-")[0] || "",
    overview: item.overview || "",
    reason,
    source,
    genre_ids: (item as unknown as { genre_ids?: number[] }).genre_ids ?? [],
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    popularity: (item as unknown as { popularity?: number }).popularity,
  };
}

// FAZ 6-A: Trakt film sonuçlarını DiscoverResponseMovie'ye dönüştürür.
// tmdbId olmayan item'lar atlanır (TMDB metadata zenginleştirmesini atlamak için).
async function traktMoviesToDiscoverMovies(
  traktMovies: TraktMovie[],
  tmdbKey: string,
  excludeSet: Set<number>,
  isColdStart: boolean = false
): Promise<DiscoverResponseMovie[]> {
  const results: DiscoverResponseMovie[] = [];

  await Promise.all(
    traktMovies
      .filter((m) => typeof m.tmdbId === "number")
      .map(async (m) => {
        const tmdbId = m.tmdbId as number;
        if (excludeSet.has(tmdbId)) return;

        // TMDB'den poster ve metadata çek
        const url = `${TMDB_BASE}/movie/${tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
        const data = await fetchJson(url);
        if (!data || !data.poster_path) return;

        // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele (1-4 oy alan filmler)
        const voteAvgFloor = data.vote_average ?? 0;
        const voteCntFloor = data.vote_count ?? 0;
        if (voteCntFloor < 5 || voteAvgFloor < 4.0) return;
        if (!isColdStart) {
          if (voteAvgFloor < 5.2 || voteCntFloor < 20) return;
        }

        results.push({
          tmdbId,
          title: data.title || data.original_title || m.title,
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year: (data.release_date || String(m.year || ""))?.split("-")[0] || "",
          overview: data.overview || "",
          reason: "Trakt topluluğu: bu filmi sevenler favori filmlerinizi de çok sevdi.",
          source: "trakt-related",
          genre_ids: (data.genres as { id: number }[] | undefined)?.map(g => g.id) ?? [],
          vote_average: data.vote_average,
          vote_count: data.vote_count,
          popularity: data.popularity,
        });
      })
  );

  return results;
}

// 2026-05: DerivedCandidate[] → DiscoverResponseMovie[] (TMDB enrichment).
// Her tmdbId için /movie/{id} çağrılır (cache-friendly). Poster yoksa item atlanır.
// excludeSet'te olan id'ler atlanır. Source'a göre uygun discriminator atanır.
async function enrichDerivedAsMovies(
  derived: DerivedCandidate[],
  tmdbKey: string,
  excludeSet: Set<number>,
  source: DiscoverResponseMovie["source"],
  isColdStart: boolean = false
): Promise<DiscoverResponseMovie[]> {
  const out: DiscoverResponseMovie[] = [];
  
  const chunkSize = 5; // TMDB metadata sorgularını 5'erli chunk'lar halinde batch'le
  for (let i = 0; i < derived.length; i += chunkSize) {
    const chunk = derived.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (d) => {
        if (excludeSet.has(d.tmdbId)) return;
        const url = `${TMDB_BASE}/movie/${d.tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
        const data = await fetchJson(url);
        if (!data || !data.poster_path) return;

        // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele (1-4 oy alan filmler)
        const voteAvgFloor = data.vote_average ?? 0;
        const voteCntFloor = data.vote_count ?? 0;
        if (voteCntFloor < 5 || voteAvgFloor < 4.0) return;
        if (!isColdStart) {
          if (voteAvgFloor < 5.2 || voteCntFloor < 20) return;
        }

        out.push({
          tmdbId: d.tmdbId,
          title: data.title || data.original_title || "",
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year: (data.release_date || "")?.split("-")[0] || "",
          overview: data.overview || "",
          reason: d.reason,
          source,
          genre_ids: (data.genres as { id: number }[] | undefined)?.map(g => g.id) ?? [],
          vote_average: data.vote_average,
          vote_count: data.vote_count,
          popularity: data.popularity,
        });
      })
    );
  }
  return out;
}

// FAZ 6-A: OMDb kalite skoru hesaplar (0-1). imdbRating ve Metascore ortalaması.
function computeQualityBoost(
  imdbRating: number | null,
  metascore: number | null
): number | undefined {
  const scores: number[] = [];
  if (imdbRating !== null) scores.push(imdbRating / 10);
  if (metascore !== null) scores.push(metascore / 100);
  if (scores.length === 0) return undefined;
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  // FAZ 2.12: Per-user kota check
  const quota = await checkAndIncrementQuota(user.id);
  if (!quota.allowed) return NextResponse.json({ error: quota.reason }, { status: 429 });

  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!tmdbKey || !geminiKey) {
    return NextResponse.json({ error: "API anahtarları eksik." }, { status: 500 });
  }

  let body: DiscoverBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { userDNA, favoriteMovies = [], favoriteTmdbIds = [], excludeTmdbIds = [], filters } = body;
  const excludeSet = new Set(excludeTmdbIds);
  const seedTmdbIds = favoriteTmdbIds.slice(0, 5);

  // W20-fix: Kullanıcının puanladığı filmleri çek — cf sinyali için zorunlu
  const adminSb = getSupabaseAdmin();
  let userRatings: Array<{ extId: string; rating: number }> = [];
  if (adminSb) {
    try {
      const { data: ratedMovies } = await adminSb
        .from("movies")
        .select("tmdb_id, rating")
        .eq("user_id", user.id)
        .not("rating", "is", null)
        .limit(500);
      if (ratedMovies && ratedMovies.length > 0) {
        userRatings = ratedMovies.map((r: { tmdb_id: number; rating: number }) => ({
          extId: String(r.tmdb_id),
          rating: r.rating,
        }));
      }
    } catch (cfErr) {
      console.error("[discover:CF] userRatings fetch error:", cfErr);
    }
  }
  console.log("[discover:CF] userId:", user.id, "adminSb:", !!adminSb, "userRatings:", userRatings.length);

  // T1: Build centralized UserTasteProfile (8 parallel DB queries, 5-min LRU cache)
  const tasteProfile = await buildUserTasteProfile(user.id, "movie");
  const isColdStart = tasteProfile.totalRated < 15;
  console.log("[discover:T1] tasteProfile built — totalRated:", tasteProfile.totalRated, "topDirectors:", tasteProfile.topDirectors.length, "genreAffinity:", tasteProfile.genreAffinity.topGenres.length, "isColdStart:", isColdStart);

  // Wave 17: Son 30 günde gösterilen film başlıklarını Gemini prompt'una ekle
  let recentlyShownTitles: string[] = [];
  if (adminSb) {
    try {
      const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
      // shown_recommendations ile movies tablosunu join et — title resolve
      const { data: shownData } = await adminSb
        .from("shown_recommendations")
        .select("ext_id")
        .eq("user_id", user.id)
        .eq("scope", "movies")
        .gte("shown_at", cutoff)
        .limit(50);

      if (shownData && shownData.length > 0) {
        const extIds = shownData.map((r: { ext_id: string }) => r.ext_id);
        // TMDB'den title'ları çöz (movies tablosundan)
        try {
          const { data: movieTitles } = await adminSb
            .from("movies")
            .select("title")
            .in("tmdb_id", extIds);
          if (movieTitles && movieTitles.length > 0) {
            recentlyShownTitles = movieTitles.map((m: { title: string }) => m.title).filter(Boolean);
          }
        } catch {
          // title resolve başarısız — fallback
        }
        // Fallback: title resolve başarısız olduysa ext_id listesi kullan
        if (recentlyShownTitles.length === 0) {
          recentlyShownTitles = extIds.slice(0, 50);
        }
      }
    } catch {
      // shown_recommendations sorgusu başarısız — sessizce devam et
    }
  }

  // T7: Gemini Deep Prompt V2 — tam profil ile zenginleştirilmiş prompt
  // Eski yüzeysel prompt (6 DNA ekseni + birkaç başlık) yerine tasteProfile kullanılıyor.
  const existingTitles = [
    ...favoriteMovies,
    ...recentlyShownTitles,
  ];
  const prompt = buildDiscoverPromptV2(tasteProfile, existingTitles, 12);

  // FAZ 6-A: İlk seed TMDB ID'si Trakt için kullanılır (tek bir seed yeterli, limit 5).
  const traktSeedId = seedTmdbIds[0];

  // Wave 18: helper — "2023-01-15" → 2023 | null
  function parseYear(d?: string): number | null {
    return d ? Number(d.slice(0, 4)) || null : null;
  }

  // ─── PARALEL: 7 mevcut kaynak + 4 yeni kullanıcı-verisi-tabanlı kaynak ──
  const [
    aiSuggestionsResult,
    tmdbRecsResult,
    tmdbSimilarResult,
    traktRecsResult,
    discoverKwResult,
    personalizedDiscoverResult,
    personDrivenResult,
    cfDrivenResult,
    embeddingKnnResult,
    crossDomainResult,
    dbThematicResult,
    keywordGateResult,
  ] = await Promise.allSettled([
      callGemini(geminiKey, prompt, { temperature: 0.9, maxOutputTokens: 8192, jsonMode: true })
        .then((raw) => parseGeminiJSON<{ title: string; year: string; reason: string }[]>(raw) || [])
        .catch(() => [] as { title: string; year: string; reason: string }[]),

      Promise.all(seedTmdbIds.map((id) => getMovieRecommendations(id, 1)))
        .then((arrays) => arrays.flat()),

      Promise.all(seedTmdbIds.map((id) => getMovieSimilar(id, 1)))
        .then((arrays) => arrays.flat()),

      // FAZ 6-A: Trakt related — seed yoksa boş dizi
      traktSeedId !== undefined
        ? getTraktRelatedByTmdbId(traktSeedId, "movie", 5).catch(() => [])
        : Promise.resolve([]),

      // Wave 18: TMDB /discover/movie ile keyword-driven 5. kaynak
      (async (): Promise<DiscoverResponseMovie[]> => {
        try {
          const topKeywords = await getUserTopKeywords(user.id, "movies", 30);
          if (topKeywords.length === 0) return [];
          const keywordIds = topKeywords.slice(0, 8).map((k) => k.id).join("|");
          const items = await getTmdbDiscover({
            withKeywords: keywordIds,
            voteCountGte: 100,
            voteAverageGte: 6.5,
            sortBy: "vote_average.desc",
            scope: "movie",
          });
          return items
            .slice(0, 12)
            .filter((item) => item.poster_path && !excludeSet.has(item.id))
            .map((item) => ({
              tmdbId: item.id,
              title: item.title ?? item.name ?? "",
              posterUrl: `${TMDB_IMG}${item.poster_path}`,
              year: String(parseYear(item.release_date ?? item.first_air_date) ?? ""),
              overview: item.overview,
              reason: "DNA keyword eşleşmesi: yüksek puan verdiğin filmlerin ortak temalarına göre seçildi.",
              source: "tmdb-discover-keywords" as const,
              genre_ids: (item as unknown as { genre_ids?: number[] }).genre_ids ?? [],
            }));
        } catch (e) {
          console.warn("[discover-keywords] failed", e);
          return [];
        }
      })(),

      // T4: Personalized TMDB Discover — Trakt trending/popular yerine profil-driven 3 paralel çağrı
      // Genre-driven + keyword-driven + people-driven (top directors)
      fetchPersonalizedDiscover(tasteProfile, "movie").catch((e) => {
        console.warn("[personalized-discover] failed", e);
        return { genreDriven: [], keywordDriven: [], peopleDriven: [], totalCandidates: 0 };
      }),

      // 2026-05 #8: PERSON-DRIVEN — top yönetmen + oyuncu filmografisi
      fetchPersonDrivenMovieCandidates(user.id, {
        excludeIds: excludeSet,
        topDirectors: 6,
        topActors: 6,
        limitPerPerson: 4,
        maxTotal: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[person-driven] failed", e);
        return [];
      }),

      // 2026-05 #9: CF-DRIVEN — yüksek puanlı filmlerin item_neighbors komşuları
      fetchCfDrivenMovieCandidates({
        userRatings,
        excludeIds: excludeSet,
        topRatedToSeed: 12,
        neighborsPerSeed: 8,
        maxTotal: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[cf-driven] failed", e);
        return [];
      }),

      // 2026-05 #10: EMBEDDING-KNN — user centroid pgvector neighbors
      fetchEmbeddingKnnMovieCandidates({
        userId: user.id,
        excludeIds: excludeSet,
        limit: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[embedding-knn] failed", e);
        return [];
      }),

      // 2026-05 #11: CROSS-DOMAIN — series centroid → similar movies
      fetchCrossDomainMovieCandidates({
        userId: user.id,
        excludeIds: excludeSet,
        limit: 12,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[cross-domain] failed", e);
        return [];
      }),

      // 2026-05 #12: DATABASE-DRIVEN THEMATIC — direct DB theme overlap query
      fetchDbThematicCandidates({
        profile: tasteProfile,
        scope: "movie",
        excludeIds: excludeSet,
        limit: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[db-thematic] failed", e);
        return [];
      }),

      // 2026-05 Faz 5: KEYWORD GATE — seçilen temalardan doğrudan DB sorgusu
      (filters?.themes && filters.themes.length > 0)
        ? fetchKeywordGateCandidates({
            scope: "movie",
            selectedThemes: filters.themes,
            excludeIds: excludeSet,
            limit: 30,
          }).catch((e): DerivedCandidate[] => {
            console.warn("[keyword-gate] failed", e);
            return [];
          })
        : Promise.resolve([] as DerivedCandidate[]),
    ]);

  const aiSuggestions = aiSuggestionsResult.status === "fulfilled" ? aiSuggestionsResult.value : [];
  const tmdbRecsItems = tmdbRecsResult.status === "fulfilled" ? tmdbRecsResult.value : [];
  const tmdbSimilarItems = tmdbSimilarResult.status === "fulfilled" ? tmdbSimilarResult.value : [];
  const traktRawItems = traktRecsResult.status === "fulfilled" ? traktRecsResult.value : [];
  const discoverKwMovies: DiscoverResponseMovie[] = discoverKwResult.status === "fulfilled" ? discoverKwResult.value : [];
  // T4: Personalized TMDB Discover sonuçları — genre/keyword/people driven
  const personalizedRaw = personalizedDiscoverResult.status === "fulfilled"
    ? personalizedDiscoverResult.value
    : { genreDriven: [], keywordDriven: [], peopleDriven: [], totalCandidates: 0 };
  // T4: PersonalizedDiscover sonuçlarını DiscoverResponseMovie'ye dönüştür
  const personalizedMovies: DiscoverResponseMovie[] = [
    ...personalizedRaw.genreDriven.map(item => ({
      tmdbId: item.id,
      title: item.title ?? item.name ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.release_date ?? item.first_air_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Profil genre eşleşmesi: senin en sevdiğin türlere göre seçildi.",
      source: "tmdb-discover-keywords" as const, // reuse existing source type
      genre_ids: item.genre_ids ?? [],
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      popularity: item.popularity,
    })),
    ...personalizedRaw.keywordDriven.map(item => ({
      tmdbId: item.id,
      title: item.title ?? item.name ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.release_date ?? item.first_air_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Profil tema eşleşmesi: DNA temaların ve anahtar kelimelere göre seçildi.",
      source: "tmdb-discover-keywords" as const,
      genre_ids: item.genre_ids ?? [],
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      popularity: item.popularity,
    })),
    ...personalizedRaw.peopleDriven.map(item => ({
      tmdbId: item.id,
      title: item.title ?? item.name ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.release_date ?? item.first_air_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Favori yönetmen filmografisi: en sevdiğin yönetmenlerin diğer eserleri.",
      source: "person-driven" as const,
      genre_ids: item.genre_ids ?? [],
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      popularity: item.popularity,
    })),
  ].filter(m => {
    if (!m.posterUrl || excludeSet.has(m.tmdbId)) return false;
    // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele
    if ((m.vote_count ?? 0) < 5 || (m.vote_average ?? 0) < 4.0) return false;
    if (!isColdStart) {
      if ((m.vote_average ?? 0) < 5.2 || (m.vote_count ?? 0) < 20) return false;
    }
    return true;
  });
  // 2026-05: yeni kaynaklar — DerivedCandidate[] (henüz TMDB enrich edilmedi)
  const personDerived: DerivedCandidate[] = personDrivenResult.status === "fulfilled" ? personDrivenResult.value : [];
  const cfDerived: DerivedCandidate[] = cfDrivenResult.status === "fulfilled" ? cfDrivenResult.value : [];
  const embeddingDerived: DerivedCandidate[] = embeddingKnnResult.status === "fulfilled" ? embeddingKnnResult.value : [];
  const crossDomainDerived: DerivedCandidate[] = crossDomainResult.status === "fulfilled" ? crossDomainResult.value : [];
  const dbThematicDerived: DerivedCandidate[] = dbThematicResult.status === "fulfilled" ? dbThematicResult.value : [];
  const keywordGateDerived: DerivedCandidate[] = keywordGateResult.status === "fulfilled" ? keywordGateResult.value : [];

  console.log(
    "[discover:sources] AI:", aiSuggestions.length,
    "TMDB-recs:", tmdbRecsItems.length,
    "TMDB-sim:", tmdbSimilarItems.length,
    "Trakt-rel:", (traktRawItems as TraktMovie[]).length,
    "kw:", discoverKwMovies.length,
    "T4-personalized:", personalizedMovies.length,
    "PERSON:", personDerived.length,
    "CF:", cfDerived.length,
    "EMB:", embeddingDerived.length,
    "XD:", crossDomainDerived.length,
    "DB-THEMATIC:", dbThematicDerived.length,
    "KW-GATE:", keywordGateDerived.length,
  );

  // 2026-05: 503 guard'ını gevşettim — kullanıcı verisi tabanlı kaynaklar bile
  // gelirse devam et. Sadece her şey boşsa hata dön.
  const totalDerivedCount = personDerived.length + cfDerived.length + embeddingDerived.length + crossDomainDerived.length + dbThematicDerived.length;
  if (
    aiSuggestions.length === 0 &&
    tmdbRecsItems.length === 0 &&
    tmdbSimilarItems.length === 0 &&
    totalDerivedCount === 0
  ) {
    return NextResponse.json(
      { error: "Yapay zeka küratörü ve TMDB öneri motoru şu an yanıt veremiyor. Lütfen tekrar deneyin." },
      { status: 503 }
    );
  }

  // ─── Gemini suggestions → TMDB search ile metadata zenginleştir ─────────
  const geminiMovies: DiscoverResponseMovie[] = [];
  await Promise.all(
    aiSuggestions.slice(0, 12).map(async (suggestion) => {
      const query = encodeURIComponent(suggestion.title);
      const url = `${TMDB_BASE}/search/movie?api_key=${tmdbKey}&query=${query}&language=tr-TR&include_adult=false`;
      const data = await fetchJson(url);
      const tmdbMatch = data?.results?.[0];
      if (tmdbMatch && tmdbMatch.id && !excludeSet.has(tmdbMatch.id) && tmdbMatch.poster_path) {
        if (!isColdStart) {
          const voteAvg = tmdbMatch.vote_average ?? 0;
          const voteCnt = tmdbMatch.vote_count ?? 0;
          if (voteAvg < 5.2 || voteCnt < 20) return;
        }
        geminiMovies.push({
          tmdbId: tmdbMatch.id,
          title: tmdbMatch.title || tmdbMatch.original_title || suggestion.title,
          posterUrl: `${TMDB_IMG}${tmdbMatch.poster_path}`,
          year: String(tmdbMatch.release_date || suggestion.year || "")?.split("-")[0] || "",
          overview: tmdbMatch.overview || "",
          reason: suggestion.reason,
          source: "gemini",
          genre_ids: tmdbMatch.genre_ids ?? [],
          vote_average: tmdbMatch.vote_average,
          vote_count: tmdbMatch.vote_count,
          popularity: tmdbMatch.popularity,
        });
      }
    })
  );

  // TMDB items → DiscoverResponseMovie (her birini 1 kez normalize, dedup ileride)
  const recsMovies: DiscoverResponseMovie[] = tmdbRecsItems
    .filter((it) => {
      if (excludeSet.has(it.id)) return false;
      // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele
      if ((it.vote_count ?? 0) < 5 || (it.vote_average ?? 0) < 4.0) return false;
      if (!isColdStart) {
        if ((it.vote_average ?? 0) < 5.2 || (it.vote_count ?? 0) < 20) return false;
      }
      return true;
    })
    .map((it) =>
      tmdbToMovie(
        it,
        "TMDB algoritması: senin favori filmlerini sevenler bu filmi de yüksek puanlamış.",
        "tmdb-recs"
      )
    )
    .filter((m): m is DiscoverResponseMovie => m !== null);

  const similarMovies: DiscoverResponseMovie[] = tmdbSimilarItems
    .filter((it) => {
      if (excludeSet.has(it.id)) return false;
      // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele
      if ((it.vote_count ?? 0) < 5 || (it.vote_average ?? 0) < 4.0) return false;
      if (!isColdStart) {
        if ((it.vote_average ?? 0) < 5.2 || (it.vote_count ?? 0) < 20) return false;
      }
      return true;
    })
    .map((it) =>
      tmdbToMovie(
        it,
        "TMDB benzerlik skoru: favorilerinle stilistik olarak yakın bir film.",
        "tmdb-similar"
      )
    )
    .filter((m): m is DiscoverResponseMovie => m !== null);

  // FAZ 6-A: Trakt items → DiscoverResponseMovie (TMDB metadata zenginleştirmeli)
  const traktMovies: DiscoverResponseMovie[] = await traktMoviesToDiscoverMovies(
    traktRawItems as TraktMovie[],
    tmdbKey,
    excludeSet,
    isColdStart
  );

  // 2026-05: 4 yeni kaynağı TMDB ile zenginleştir — paralel.
  const [personMovies, cfMovies, embeddingMovies, crossDomainMovies, dbThematicMovies, keywordGateMovies] = await Promise.all([
    enrichDerivedAsMovies(personDerived, tmdbKey, excludeSet, "person-driven", isColdStart),
    enrichDerivedAsMovies(cfDerived, tmdbKey, excludeSet, "cf-neighbors", isColdStart),
    enrichDerivedAsMovies(embeddingDerived, tmdbKey, excludeSet, "embedding-knn", isColdStart),
    enrichDerivedAsMovies(crossDomainDerived, tmdbKey, excludeSet, "cross-domain", isColdStart),
    enrichDerivedAsMovies(dbThematicDerived, tmdbKey, excludeSet, "db-thematic", isColdStart),
    enrichDerivedAsMovies(keywordGateDerived, tmdbKey, excludeSet, "keyword-gate", isColdStart),
  ]);

  console.log(
    "[discover:enriched] PERSON:", personMovies.length,
    "CF:", cfMovies.length,
    "EMB:", embeddingMovies.length,
    "XD:", crossDomainMovies.length,
  );

  // ─── Dedup union + kaynak karıştırma ────────────────────────────────────
  // 2026-05 yeni sıra: kullanıcı-verisi-tabanlı kaynaklar (person/cf/embedding/xd)
  // garantili öne alınır; AI + TMDB recs/sim aralara serpiştirilir. Bu sayede
  // final top 15'in çoğunluğu person/cf/embedding sinyali aktif adaylardan oluşur.
  const seen = new Set<number>();
  const candidatesRaw: DiscoverResponseMovie[] = [];

  const interleave = [
    // 2026-05 Faz 5: Keyword gate adayları EN ÖNCE (tema seçilmişse en önemli kaynak)
    ...keywordGateMovies.slice(0, 6),
    // İlk dalga (15 garanti slot) — user-verisi öncelikli
    ...dbThematicMovies.slice(0, 3),
    ...personMovies.slice(0, 4),
    ...cfMovies.slice(0, 3),
    ...embeddingMovies.slice(0, 3),
    ...crossDomainMovies.slice(0, 2),
    ...geminiMovies.slice(0, 4),
    ...recsMovies.slice(0, 2),
    ...similarMovies.slice(0, 2),
    ...traktMovies.slice(0, 1),
    ...discoverKwMovies.slice(0, 2),
    ...personalizedMovies.slice(0, 6), // T4: profil-driven TMDB Discover
    // İkinci dalga (kalan tüm adaylar — havuz büyüsün, MMR/bandit seçsin)
    ...dbThematicMovies.slice(3),
    ...personMovies.slice(4),
    ...cfMovies.slice(3),
    ...embeddingMovies.slice(3),
    ...crossDomainMovies.slice(2),
    ...geminiMovies.slice(4),
    ...recsMovies.slice(2),
    ...similarMovies.slice(2),
    ...traktMovies.slice(1),
    ...discoverKwMovies.slice(2),
    ...personalizedMovies.slice(6), // T4: kalan personalizedDiscover adayları
    ...keywordGateMovies.slice(6), // keyword gate kalan
  ];

  for (const m of interleave) {
    if (seen.has(m.tmdbId)) continue;
    seen.add(m.tmdbId);
    candidatesRaw.push(m);
  }

  if (candidatesRaw.length === 0) {
    return NextResponse.json(
      { error: "Bu profil için şu an öneri oluşturulamadı." },
      { status: 503 }
    );
  }

  // FAZ 6-A: OMDb kalite skoru — post-interleave ilk 20 aday için (kota tasarrufu).
  // Başarısız olursa qualityBoost undefined kalır → çarpan 1.0 (etkisiz).
  const omdbSlice = candidatesRaw.slice(0, 20);
  const omdbBoostMap = new Map<number, number | undefined>();

  // Eş zamanlı 5'erli chunk'lar halinde OMDb sorgula (kota ve gecikme dengesi).
  const chunkSize = 5;
  for (let i = 0; i < omdbSlice.length; i += chunkSize) {
    const chunk = omdbSlice.slice(i, i + chunkSize);
    const chunkResults = await Promise.allSettled(
      chunk.map((m) =>
        getOmdbBySearch(m.title, m.year ? parseInt(m.year, 10) : undefined)
      )
    );
    for (let j = 0; j < chunk.length; j++) {
      const res = chunkResults[j];
      if (res.status === "fulfilled" && res.value) {
        omdbBoostMap.set(
          chunk[j].tmdbId,
          computeQualityBoost(res.value.imdbRating, res.value.metascore)
        );
      }
    }
  }

  // FAZ 5.3-5.5 — Hybrid scorer + bandit re-rank
  // 2026-05: yeni 4 kaynak eklendi (person/cf/embedding/cross-domain).
  const sourceToCandidateSource: Record<DiscoverResponseMovie["source"], DiscoverCandidate["source"]> = {
    "gemini": "ai",
    "tmdb-recs": "external",
    "tmdb-similar": "external",
    "trakt-related": "external",
    "tmdb-discover-keywords": "external",
    "trakt-trending": "external",
    "trakt-popular": "external",
    "person-driven": "person",
    "cf-neighbors": "cf",
    "embedding-knn": "external",
    "cross-domain": "cross_domain",
    "db-thematic": "cf",
    "keyword-gate": "cf",
  };

  const variant = assignVariant(user.id);
  const candidates: DiscoverCandidate[] = candidatesRaw.map((m, idx) => {
    const isAi = m.source === "gemini";
    const aiRankInPool = isAi ? geminiMovies.findIndex((g) => g.tmdbId === m.tmdbId) : -1;
    const extPool: DiscoverResponseMovie[] =
      m.source === "tmdb-recs"
        ? recsMovies
        : m.source === "trakt-related"
        ? traktMovies
        : m.source === "tmdb-discover-keywords"
        ? [...discoverKwMovies, ...personalizedMovies]
        : m.source === "person-driven"
        ? [...personMovies, ...personalizedMovies.filter(p => p.source === "person-driven")]
        : m.source === "cf-neighbors"
        ? cfMovies
        : m.source === "embedding-knn"
        ? embeddingMovies
        : m.source === "cross-domain"
        ? crossDomainMovies
        : m.source === "db-thematic"
        ? dbThematicMovies
        : similarMovies;
    const extRankInPool = !isAi
      ? extPool.findIndex((t) => t.tmdbId === m.tmdbId)
      : -1;
    return {
      item: m as unknown as Record<string, unknown>,
      extId: String(m.tmdbId),
      source: sourceToCandidateSource[m.source],
      aiRank: isAi ? (aiRankInPool >= 0 ? aiRankInPool : idx) : undefined,
      externalRank: !isAi ? (extRankInPool >= 0 ? extRankInPool : idx) : undefined,
      qualityBoost: omdbBoostMap.get(m.tmdbId),
    };
  });

  const userHistory = excludeTmdbIds.map(String);
  const ranked = await rankDiscoverCandidates(candidates, {
    userId: user.id,
    scope: "movie",
    userHistoryExtIds: userHistory,
    userRatings,
    variant: variant as keyof typeof import("@/lib/recommender/hybridScorer").WEIGHTS_BY_VARIANT,
    finalSize: 15,
    explorationCount: 2,
    filters,
    selectedThemes: filters?.themes,
    userTasteProfile: tasteProfile, // T1/T8/T9: profil gate + anti-spam
  });

  const final: DiscoverResponseMovie[] = ranked
    .map((c) => {
      const item = c.item as unknown as DiscoverResponseMovie;
      const rawCandidateGenres = (Array.isArray(item.genre_ids)
        ? item.genre_ids
        : Array.isArray((item as any).genres)
        ? (item as any).genres
        : []) as unknown[];

      const candidateGenres = rawCandidateGenres
        .map((g) => {
          if (g && typeof g === "object" && "id" in g) {
            return (g as any).id as number;
          }
          if (typeof g === "string") {
            return parseInt(g, 10);
          }
          return g as number;
        })
        .filter((gid): gid is number => typeof gid === "number" && !isNaN(gid));

      const directorName = (item as unknown as Record<string, unknown>).directorName as string | undefined;
      const whySignals = isColdStart
        ? coldStartExplanation()
        : generateWhySignals(
            c.rawSignals ?? {},
            directorName,
            candidateGenres,
            tasteProfile
          );

      const candItem = c.item as Record<string, unknown>;
      return {
        ...item,
        scoreBreakdown: c.scoreBreakdown,
        compatibility: candItem.compatibility as number | undefined,
        matchSignals: candItem.matchSignals as DiscoverResponseMovie["matchSignals"],
        whySignals,
      };
    })
    .slice(0, 15);

  // FAZ 5.6 / 6.5 — telemetri: gösterilen her film için "shown" event'i logla (fire-and-forget)
  // 2026-05: yeni kaynaklar eklendi.
  const sourceMap: Record<DiscoverResponseMovie["source"], RecSource> = {
    "gemini": "ai",
    "tmdb-recs": "external",
    "tmdb-similar": "external",
    "trakt-related": "external",
    "tmdb-discover-keywords": "external",
    "trakt-trending": "external",
    "trakt-popular": "external",
    "person-driven": "person",
    "cf-neighbors": "cf",
    "embedding-knn": "external",
    "cross-domain": "cross_domain",
    "db-thematic": "cf",
    "keyword-gate": "cf",
  };
  void logRecommendationEventsBatch(
    final.map((item, rank) => ({
      userId: user.id,
      scope: "movie" as const,
      extId: String(item.tmdbId),
      action: "shown" as const,
      source: sourceMap[item.source],
      variant,
      metadata: { rank },
    }))
  );

  return NextResponse.json({ recommendations: final });
}
