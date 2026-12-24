import { NextRequest, NextResponse } from "next/server";
import type { SeriesDNA } from "@/store/useSeriesStore";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getSeriesRecommendations, getSeriesSimilar, getTmdbDiscover, type TmdbItem } from "@/lib/external/tmdb";
import { getUserTopKeywords } from "@/lib/recommender/keywordExtraction";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";
import { logRecommendationEventsBatch, type RecSource } from "@/lib/telemetry/recommendation";
import { assignVariant } from "@/lib/experiments";
import { rankDiscoverCandidates, type DiscoverCandidate, type DiscoverFilters, type ScoreBreakdown } from "@/lib/recommender/discoverPipeline";
import { getTraktRelatedByTmdbId, getTraktTrendingShows, getTraktPopularShows, type TraktShow } from "@/lib/external/trakt";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  fetchCfDrivenSeriesCandidates,
  fetchEmbeddingKnnSeriesCandidates,
  fetchCrossDomainSeriesCandidates,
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
// 2026-05: kullanıcı-verisi-tabanlı 3 kaynak (cf/embedding/cross-domain) eklendi.
// Series için person-driven yok (TMDB API'da getPersonTvCredits wrapper'ı henüz yok).
interface DiscoverResponseSeries {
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
  userDNA: SeriesDNA | null;
  favoriteSeriess: string[];
  // FAZ 1.6: TMDB recs/similar seed olarak kullanılır (en çok 5 alınır).
  favoriteTmdbIds?: number[];
  excludeTmdbIds: number[];
  // Wave 22: movies parity — opsiyonel filter/sort
  filters?: DiscoverFilters;
};

async function fetchJson(url: string) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  return res.json();
}

function tmdbToSeries(
  item: TmdbItem,
  reason: string,
  source: DiscoverResponseSeries["source"]
): DiscoverResponseSeries | null {
  if (!item.poster_path) return null;
  return {
    tmdbId: item.id,
    title: item.title,
    posterUrl: `${TMDB_IMG}${item.poster_path}`,
    year: (item.first_air_date || "")?.split("-")[0] || "",
    overview: item.overview || "",
    reason,
    source,
    genre_ids: (item as unknown as { genre_ids?: number[] }).genre_ids ?? [],
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    popularity: (item as unknown as { popularity?: number }).popularity,
  };
}

// FAZ 6-A: Trakt dizi sonuçlarını DiscoverResponseSeries'e dönüştürür.
// tmdbId olmayan item'lar atlanır (TMDB metadata zenginleştirmesini atlamak için).
async function traktShowsToDiscoverSeries(
  traktShows: TraktShow[],
  tmdbKey: string,
  excludeSet: Set<number>,
  isColdStart: boolean = false
): Promise<DiscoverResponseSeries[]> {
  const results: DiscoverResponseSeries[] = [];

  await Promise.all(
    traktShows
      .filter((s) => typeof s.tmdbId === "number")
      .map(async (s) => {
        const tmdbId = s.tmdbId as number;
        if (excludeSet.has(tmdbId)) return;

        // TMDB'den poster ve metadata çek
        const url = `${TMDB_BASE}/tv/${tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
        const data = await fetchJson(url);
        if (!data || !data.poster_path) return;

        if (!isColdStart) {
          const voteAvg = data.vote_average ?? 0;
          const voteCnt = data.vote_count ?? 0;
          if (voteAvg < 5.2 || voteCnt < 20) return;
        }

        results.push({
          tmdbId,
          title: data.name || data.original_name || s.title,
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year: (data.first_air_date || String(s.year || ""))?.split("-")[0] || "",
          overview: data.overview || "",
          reason: "İzlediğin dizilerle ilişkili olarak Trakt üzerinden bulundu.",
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

// 2026-05: DerivedCandidate[] → DiscoverResponseSeries[] (TMDB /tv/{id} enrichment)
async function enrichDerivedAsSeries(
  derived: DerivedCandidate[],
  tmdbKey: string,
  excludeSet: Set<number>,
  source: DiscoverResponseSeries["source"],
  isColdStart: boolean = false
): Promise<DiscoverResponseSeries[]> {
  const out: DiscoverResponseSeries[] = [];
  
  const chunkSize = 5; // TMDB metadata sorgularını 5'erli chunk'lar halinde batch'le
  for (let i = 0; i < derived.length; i += chunkSize) {
    const chunk = derived.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (d) => {
        if (excludeSet.has(d.tmdbId)) return;
        const url = `${TMDB_BASE}/tv/${d.tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
        const data = await fetchJson(url);
        if (!data || !data.poster_path) return;

        // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele (1-4 oy alan diziler)
        const voteAvgFloor = data.vote_average ?? 0;
        const voteCntFloor = data.vote_count ?? 0;
        if (voteCntFloor < 5 || voteAvgFloor < 4.0) return;
        if (!isColdStart) {
          if (voteAvgFloor < 5.2 || voteCntFloor < 20) return;
        }

        out.push({
          tmdbId: d.tmdbId,
          title: data.name || data.original_name || "",
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year: (data.first_air_date || "")?.split("-")[0] || "",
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

  const { userDNA, favoriteSeriess = [], favoriteTmdbIds = [], excludeTmdbIds = [], filters } = body;
  const excludeSet = new Set(excludeTmdbIds);
  const seedTmdbIds = favoriteTmdbIds.slice(0, 5);

  // 2026-05: Kullanıcının puanladığı dizileri çek — CF candidate üretimi için zorunlu
  const adminSb = getSupabaseAdmin();
  let userRatings: Array<{ extId: string; rating: number }> = [];
  if (adminSb) {
    try {
      const { data: ratedSeries } = await adminSb
        .from("series")
        .select("tmdb_id, rating")
        .eq("user_id", user.id)
        .not("rating", "is", null)
        .limit(500);
      if (ratedSeries && ratedSeries.length > 0) {
        userRatings = ratedSeries.map((r: { tmdb_id: number; rating: number }) => ({
          extId: String(r.tmdb_id),
          rating: r.rating,
        }));
      }
    } catch (cfErr) {
      console.error("[series-discover:CF] userRatings fetch error:", cfErr);
    }
  }

  // T1: Build centralized UserTasteProfile (8 parallel DB queries, 5-min LRU cache)
  const tasteProfile = await buildUserTasteProfile(user.id, "series");
  const isColdStart = tasteProfile.totalRated < 15;
  console.log("[series-discover:T1] tasteProfile built — totalRated:", tasteProfile.totalRated, "isColdStart:", isColdStart);

  // Wave 17: Son 30 günde gösterilen dizi başlıklarını Gemini prompt'una ekle
  let recentlyShownTitles: string[] = [];
  if (adminSb) {
    try {
      const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
      const { data: shownData } = await adminSb
        .from("shown_recommendations")
        .select("ext_id")
        .eq("user_id", user.id)
        .eq("scope", "series")
        .gte("shown_at", cutoff)
        .limit(50);

      if (shownData && shownData.length > 0) {
        const extIds = shownData.map((r: { ext_id: string }) => r.ext_id);
        // series tablosundan title'ları çöz
        try {
          const { data: seriesTitles } = await adminSb
            .from("series")
            .select("title")
            .in("tmdb_id", extIds);
          if (seriesTitles && seriesTitles.length > 0) {
            recentlyShownTitles = seriesTitles.map((s: { title: string }) => s.title).filter(Boolean);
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
  const existingTitles = [
    ...favoriteSeriess,
    ...recentlyShownTitles,
  ];
  const prompt = buildDiscoverPromptV2(tasteProfile, existingTitles, 12);

  // FAZ 6-A: İlk seed TMDB ID'si Trakt için kullanılır.
  const traktSeedId = seedTmdbIds[0];

  // Wave 18: helper — "2023-01-15" → 2023 | null
  function parseYear(d?: string): number | null {
    return d ? Number(d.slice(0, 4)) || null : null;
  }

  // ─── PARALEL: 7 mevcut kaynak + 3 yeni kullanıcı-verisi-tabanlı kaynak ──
  const [
    aiSuggestionsResult,
    tmdbRecsResult,
    tmdbSimilarResult,
    traktRecsResult,
    discoverKwResult,
    personalizedDiscoverResult,
    cfDrivenResult,
    embeddingKnnResult,
    crossDomainResult,
    dbThematicResult,
    keywordGateResult,
  ] = await Promise.allSettled([
      callGemini(geminiKey, prompt, { temperature: 0.9, maxOutputTokens: 8192, jsonMode: true })
        .then((raw) => parseGeminiJSON<{ title: string; year: string; reason: string }[]>(raw) || [])
        .catch(() => [] as { title: string; year: string; reason: string }[]),

      Promise.all(seedTmdbIds.map((id) => getSeriesRecommendations(id, 1)))
        .then((arrays) => arrays.flat()),

      Promise.all(seedTmdbIds.map((id) => getSeriesSimilar(id, 1)))
        .then((arrays) => arrays.flat()),

      // FAZ 6-A: Trakt related — seed yoksa boş dizi
      traktSeedId !== undefined
        ? getTraktRelatedByTmdbId(traktSeedId, "show", 5).catch(() => [])
        : Promise.resolve([]),

      // Wave 18: TMDB /discover/tv ile keyword-driven 5. kaynak
      (async (): Promise<DiscoverResponseSeries[]> => {
        try {
          const topKeywords = await getUserTopKeywords(user.id, "series", 30);
          if (topKeywords.length === 0) return [];
          const keywordIds = topKeywords.slice(0, 8).map((k) => k.id).join("|");
          const items = await getTmdbDiscover({
            withKeywords: keywordIds,
            voteCountGte: 100,
            voteAverageGte: 6.5,
            sortBy: "vote_average.desc",
            scope: "tv",
          });
          return items
            .slice(0, 12)
            .filter((item) => item.poster_path && !excludeSet.has(item.id))
            .map((item) => ({
              tmdbId: item.id,
              title: item.name ?? item.title ?? "",
              posterUrl: `${TMDB_IMG}${item.poster_path}`,
              year: String(parseYear(item.first_air_date ?? item.release_date) ?? ""),
              overview: item.overview,
              reason: "DNA keyword eşleşmesi: yüksek puan verdiğin dizilerin ortak temalarına göre seçildi.",
              source: "tmdb-discover-keywords" as const,
              genre_ids: (item as unknown as { genre_ids?: number[] }).genre_ids ?? [],
            }));
        } catch (e) {
          console.warn("[discover-keywords] failed", e);
          return [];
        }
      })(),

      // T4: Personalized TMDB Discover — Trakt trending/popular yerine profil-driven
      fetchPersonalizedDiscover(tasteProfile, "tv").catch((e) => {
        console.warn("[personalized-discover] failed", e);
        return { genreDriven: [], keywordDriven: [], peopleDriven: [], totalCandidates: 0 };
      }),

      // 2026-05 #8: CF-DRIVEN — yüksek puanlı dizilerin item_neighbors komşuları
      fetchCfDrivenSeriesCandidates({
        userRatings,
        excludeIds: excludeSet,
        topRatedToSeed: 12,
        neighborsPerSeed: 8,
        maxTotal: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[cf-driven] failed", e);
        return [];
      }),

      // 2026-05 #9: EMBEDDING-KNN — user series centroid pgvector neighbors
      fetchEmbeddingKnnSeriesCandidates({
        userId: user.id,
        excludeIds: excludeSet,
        limit: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[embedding-knn] failed", e);
        return [];
      }),

      // 2026-05 #10: CROSS-DOMAIN — movie centroid → similar series
      fetchCrossDomainSeriesCandidates({
        userId: user.id,
        excludeIds: excludeSet,
        limit: 12,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[cross-domain] failed", e);
        return [];
      }),

      // 2026-05 #11: DATABASE-DRIVEN THEMATIC — direct DB theme overlap query
      fetchDbThematicCandidates({
        profile: tasteProfile,
        scope: "series",
        excludeIds: excludeSet,
        limit: 18,
      }).catch((e): DerivedCandidate[] => {
        console.warn("[db-thematic] failed", e);
        return [];
      }),

      // 2026-05 Faz 5: KEYWORD GATE — seçilen temalardan doğrudan DB sorgusu
      (filters?.themes && filters.themes.length > 0)
        ? fetchKeywordGateCandidates({
            scope: "series",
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
  const discoverKwSeries: DiscoverResponseSeries[] = discoverKwResult.status === "fulfilled" ? discoverKwResult.value : [];
  // T4: Personalized TMDB Discover sonuçları
  const personalizedRaw = personalizedDiscoverResult.status === "fulfilled"
    ? personalizedDiscoverResult.value
    : { genreDriven: [], keywordDriven: [], peopleDriven: [], totalCandidates: 0 };
  const personalizedSeries: DiscoverResponseSeries[] = [
    ...personalizedRaw.genreDriven.map(item => ({
      tmdbId: item.id,
      title: item.name ?? item.title ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.first_air_date ?? item.release_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Profil eşleşmesi: senin zevk profiline göre seçildi.",
      source: "tmdb-discover-keywords" as const,
      genre_ids: item.genre_ids ?? [],
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      popularity: item.popularity,
    })),
    ...personalizedRaw.keywordDriven.map(item => ({
      tmdbId: item.id,
      title: item.name ?? item.title ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.first_air_date ?? item.release_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Profil eşleşmesi: senin zevk profiline göre seçildi.",
      source: "tmdb-discover-keywords" as const,
      genre_ids: item.genre_ids ?? [],
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      popularity: item.popularity,
    })),
    ...personalizedRaw.peopleDriven.map(item => ({
      tmdbId: item.id,
      title: item.name ?? item.title ?? "",
      posterUrl: item.poster_path ? `${TMDB_IMG}${item.poster_path}` : "",
      year: String(parseYear(item.first_air_date ?? item.release_date) ?? ""),
      overview: item.overview ?? "",
      reason: "Profil eşleşmesi: senin zevk profiline göre seçildi.",
      source: "tmdb-discover-keywords" as const,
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
  // 2026-05: yeni kaynaklar
  const cfDerived: DerivedCandidate[] = cfDrivenResult.status === "fulfilled" ? cfDrivenResult.value : [];
  const embeddingDerived: DerivedCandidate[] = embeddingKnnResult.status === "fulfilled" ? embeddingKnnResult.value : [];
  const crossDomainDerived: DerivedCandidate[] = crossDomainResult.status === "fulfilled" ? crossDomainResult.value : [];
  const dbThematicDerived: DerivedCandidate[] = dbThematicResult.status === "fulfilled" ? dbThematicResult.value : [];
  const keywordGateDerived: DerivedCandidate[] = keywordGateResult.status === "fulfilled" ? keywordGateResult.value : [];

  console.log(
    "[series-discover:sources] AI:", aiSuggestions.length,
    "recs:", tmdbRecsItems.length,
    "sim:", tmdbSimilarItems.length,
    "trakt-rel:", (traktRawItems as TraktShow[]).length,
    "kw:", discoverKwSeries.length,
    "T4-personalized:", personalizedSeries.length,
    "CF:", cfDerived.length,
    "EMB:", embeddingDerived.length,
    "XD:", crossDomainDerived.length,
    "DB-THEMATIC:", dbThematicDerived.length,
    "KW-GATE:", keywordGateDerived.length,
  );

  const totalDerivedCount = cfDerived.length + embeddingDerived.length + crossDomainDerived.length + dbThematicDerived.length;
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
  const geminiSeries: DiscoverResponseSeries[] = [];
  await Promise.all(
    aiSuggestions.slice(0, 12).map(async (suggestion) => {
      const query = encodeURIComponent(suggestion.title);
      const url = `${TMDB_BASE}/search/tv?api_key=${tmdbKey}&query=${query}&language=tr-TR&include_adult=false`;
      const data = await fetchJson(url);
      const tmdbMatch = data?.results?.[0];
      if (tmdbMatch && tmdbMatch.id && !excludeSet.has(tmdbMatch.id) && tmdbMatch.poster_path) {
        // 2026-05 — Kalite tabanı: cold start'ta bile gerçek gürültüyü ele
        const voteAvgFloor = tmdbMatch.vote_average ?? 0;
        const voteCntFloor = tmdbMatch.vote_count ?? 0;
        if (voteCntFloor < 5 || voteAvgFloor < 4.0) return;
        if (!isColdStart) {
          if (voteAvgFloor < 5.2 || voteCntFloor < 20) return;
        }
        geminiSeries.push({
          tmdbId: tmdbMatch.id,
          title: tmdbMatch.name || tmdbMatch.original_name || suggestion.title,
          posterUrl: `${TMDB_IMG}${tmdbMatch.poster_path}`,
          year: String(tmdbMatch.first_air_date || suggestion.year || "")?.split("-")[0] || "",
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

  const recsSeries: DiscoverResponseSeries[] = tmdbRecsItems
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
      tmdbToSeries(
        it,
        "TMDB algoritması: senin favori dizilerini sevenler bunu da yüksek puanlamış.",
        "tmdb-recs"
      )
    )
    .filter((m): m is DiscoverResponseSeries => m !== null);

  const similarSeries: DiscoverResponseSeries[] = tmdbSimilarItems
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
      tmdbToSeries(
        it,
        "TMDB benzerlik skoru: favorilerinle stilistik olarak yakın bir dizi.",
        "tmdb-similar"
      )
    )
    .filter((m): m is DiscoverResponseSeries => m !== null);

  // FAZ 6-A: Trakt items → DiscoverResponseSeries (TMDB metadata zenginleştirmeli)
  const traktSeries: DiscoverResponseSeries[] = await traktShowsToDiscoverSeries(
    traktRawItems as TraktShow[],
    tmdbKey,
    excludeSet,
    isColdStart
  );

  // 2026-05: yeni kaynakları TMDB ile zenginleştir — paralel.
  const [cfSeriesItems, embeddingSeriesItems, crossDomainSeriesItems, dbThematicSeriesItems, keywordGateSeriesItems] = await Promise.all([
    enrichDerivedAsSeries(cfDerived, tmdbKey, excludeSet, "cf-neighbors", isColdStart),
    enrichDerivedAsSeries(embeddingDerived, tmdbKey, excludeSet, "embedding-knn", isColdStart),
    enrichDerivedAsSeries(crossDomainDerived, tmdbKey, excludeSet, "cross-domain", isColdStart),
    enrichDerivedAsSeries(dbThematicDerived, tmdbKey, excludeSet, "db-thematic", isColdStart),
    enrichDerivedAsSeries(keywordGateDerived, tmdbKey, excludeSet, "keyword-gate", isColdStart),
  ]);

  console.log(
    "[series-discover:enriched] CF:", cfSeriesItems.length,
    "EMB:", embeddingSeriesItems.length,
    "XD:", crossDomainSeriesItems.length,
    "DB-THEMATIC:", dbThematicSeriesItems.length,
  );

  // ─── Dedup union + kaynak karıştırma ────────────────────────────────────
  // 2026-05: kullanıcı-verisi-tabanlı kaynaklar (cf/embedding/xd) garantili öne;
  // AI + TMDB recs/sim aralara serpiştirilir.
  const seen = new Set<number>();
  const candidatesRaw: DiscoverResponseSeries[] = [];

  const interleave = [
    // 2026-05 Faz 5: Keyword gate adayları EN ÖNCE
    ...keywordGateSeriesItems.slice(0, 6),
    // İlk dalga (15 garanti slot) — user-verisi öncelikli
    ...dbThematicSeriesItems.slice(0, 3),
    ...cfSeriesItems.slice(0, 4),
    ...embeddingSeriesItems.slice(0, 3),
    ...crossDomainSeriesItems.slice(0, 2),
    ...geminiSeries.slice(0, 4),
    ...recsSeries.slice(0, 2),
    ...similarSeries.slice(0, 2),
    ...traktSeries.slice(0, 1),
    ...discoverKwSeries.slice(0, 2),
    ...personalizedSeries.slice(0, 6), // T4: profil-driven
    // İkinci dalga — kalan tüm adaylar
    ...dbThematicSeriesItems.slice(3),
    ...cfSeriesItems.slice(4),
    ...embeddingSeriesItems.slice(3),
    ...crossDomainSeriesItems.slice(2),
    ...geminiSeries.slice(4),
    ...recsSeries.slice(2),
    ...similarSeries.slice(2),
    ...traktSeries.slice(1),
    ...discoverKwSeries.slice(2),
    ...personalizedSeries.slice(6),
    ...keywordGateSeriesItems.slice(6),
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

  // FAZ 5.3-5.5 — Hybrid scorer + bandit re-rank
  // 2026-05: yeni 3 kaynak eklendi (cf/embedding/cross-domain).
  const sourceToCandidateSource: Record<DiscoverResponseSeries["source"], DiscoverCandidate["source"]> = {
    "gemini": "ai",
    "tmdb-recs": "external",
    "tmdb-similar": "external",
    "trakt-related": "external",
    "tmdb-discover-keywords": "external",
    "trakt-trending": "external",
    "trakt-popular": "external",
    "cf-neighbors": "cf",
    "embedding-knn": "external",
    "cross-domain": "cross_domain",
    "db-thematic": "cf",
    "keyword-gate": "cf",
  };

  const variant = assignVariant(user.id);
  const candidates: DiscoverCandidate[] = candidatesRaw.map((m, idx) => {
    const isAi = m.source === "gemini";
    const aiRankInPool = isAi ? geminiSeries.findIndex((g) => g.tmdbId === m.tmdbId) : -1;
    const extPool: DiscoverResponseSeries[] =
      m.source === "tmdb-recs"
        ? recsSeries
        : m.source === "trakt-related"
        ? traktSeries
        : m.source === "tmdb-discover-keywords"
        ? [...discoverKwSeries, ...personalizedSeries]
        : m.source === "cf-neighbors"
        ? cfSeriesItems
        : m.source === "embedding-knn"
        ? embeddingSeriesItems
        : m.source === "cross-domain"
        ? crossDomainSeriesItems
        : m.source === "db-thematic"
        ? dbThematicSeriesItems
        : similarSeries;
    const extRankInPool = !isAi
      ? extPool.findIndex((t) => t.tmdbId === m.tmdbId)
      : -1;
    return {
      item: m as unknown as Record<string, unknown>,
      extId: String(m.tmdbId),
      source: sourceToCandidateSource[m.source],
      aiRank: isAi ? (aiRankInPool >= 0 ? aiRankInPool : idx) : undefined,
      externalRank: !isAi ? (extRankInPool >= 0 ? extRankInPool : idx) : undefined,
      // Dizi route'unda OMDb kullanılmaz — qualityBoost undefined (nötr çarpan 1.0).
    };
  });

  const userHistory = excludeTmdbIds.map(String);
  const ranked = await rankDiscoverCandidates(candidates, {
    userId: user.id,
    scope: "series",
    userHistoryExtIds: userHistory,
    userRatings,
    variant: variant as keyof typeof import("@/lib/recommender/hybridScorer").WEIGHTS_BY_VARIANT,
    finalSize: 15,
    explorationCount: 2,
    filters,
    selectedThemes: filters?.themes,
    userTasteProfile: tasteProfile, // T1/T8/T9
  });

  const final: DiscoverResponseSeries[] = ranked
    .map((c) => {
      const item = c.item as unknown as DiscoverResponseSeries;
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
        matchSignals: candItem.matchSignals as DiscoverResponseSeries["matchSignals"],
        whySignals,
      };
    })
    .slice(0, 15);

  // FAZ 5.6 / 6.5 — telemetri: gösterilen her dizi için "shown" event'i logla (fire-and-forget)
  // 2026-05: yeni kaynaklar (cf/embedding/cross-domain) eklendi.
  const sourceMap: Record<DiscoverResponseSeries["source"], RecSource> = {
    "gemini": "ai",
    "tmdb-recs": "external",
    "tmdb-similar": "external",
    "trakt-related": "external",
    "tmdb-discover-keywords": "external",
    "trakt-trending": "external",
    "cf-neighbors": "cf",
    "embedding-knn": "external",
    "cross-domain": "cross_domain",
    "trakt-popular": "external",
    "db-thematic": "cf",
    "keyword-gate": "cf",
  };
  void logRecommendationEventsBatch(
    final.map((item, rank) => ({
      userId: user.id,
      scope: "series" as const,
      extId: String(item.tmdbId),
      action: "shown" as const,
      source: sourceMap[item.source],
      variant,
      metadata: { rank },
    }))
  );

  return NextResponse.json({ recommendations: final });
}
