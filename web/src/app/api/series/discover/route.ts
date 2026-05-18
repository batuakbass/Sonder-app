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
  type DerivedCandidate,
} from "@/lib/recommender/candidateSources";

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
    | "cross-domain";
  /** Wave 22: movies parity — skor bileşen dökümü */
  scoreBreakdown?: ScoreBreakdown;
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
  };
}

// FAZ 6-A: Trakt dizi sonuçlarını DiscoverResponseSeries'e dönüştürür.
// tmdbId olmayan item'lar atlanır (TMDB metadata zenginleştirmesini atlamak için).
async function traktShowsToDiscoverSeries(
  traktShows: TraktShow[],
  tmdbKey: string,
  excludeSet: Set<number>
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

        results.push({
          tmdbId,
          title: data.name || data.original_name || s.title,
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year: (data.first_air_date || String(s.year || ""))?.split("-")[0] || "",
          overview: data.overview || "",
          reason: "Trakt topluluğu: bu diziyi sevenler favori dizilerinizi de çok sevdi.",
          source: "trakt-related",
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
  source: DiscoverResponseSeries["source"]
): Promise<DiscoverResponseSeries[]> {
  const out: DiscoverResponseSeries[] = [];
  await Promise.all(
    derived.map(async (d) => {
      if (excludeSet.has(d.tmdbId)) return;
      const url = `${TMDB_BASE}/tv/${d.tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
      const data = await fetchJson(url);
      if (!data || !data.poster_path) return;
      out.push({
        tmdbId: d.tmdbId,
        title: data.name || data.original_name || "",
        posterUrl: `${TMDB_IMG}${data.poster_path}`,
        year: (data.first_air_date || "")?.split("-")[0] || "",
        overview: data.overview || "",
        reason: d.reason,
        source,
      });
    })
  );
  return out;
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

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

  const dnaContext = userDNA
    ? `
Atmosfer: ${userDNA.atmosphere.join(", ")}
Temalar: ${userDNA.themes.join(", ")}
Sinematografi: ${userDNA.cinematography.join(", ")}
Tempo: ${userDNA.pacing}/10, Ruh Hali: ${userDNA.mood}/10, Karmaşıklık: ${userDNA.complexity}/10`
    : "Kullanıcının henüz analiz edilmiş DNA profili yok. Sadece sevdiği dizilere dayanarak zevkini tahmin et.";

  const shownExclusionNote = recentlyShownTitles.length > 0
    ? `\nASLA bu dizileri önerme (son 30 günde zaten gösterildi):\n${recentlyShownTitles.slice(0, 50).join(", ")}\n`
    : "";

  const prompt = `Sen uzman bir dizi (TV Series) küratörüsün. Kullanıcıya birbirinden tamamen farklı (ana akım, kült, mini dizi, uluslararası), daha önce önerilmemiş 12 harika DİZİ önermelisin.

KULLANICI PROFİLİ:
${dnaContext}

Kullanıcının En Sevdiği Diziler: ${favoriteSeriess.length > 0 ? favoriteSeriess.join(", ") : "Henüz yok. Yukarıdaki DNA'ya tam uyan başyapıtlar öner."}
${shownExclusionNote}
ÖNEMLİ KURALLAR:
1. Her seferinde FARKLI diziler öner. Sürekli popüler olan aynı 10 diziyi önerme. Ufuk açıcı ol. Dışlanacak ID'lerle ilgilenme, sadece çok taze öneriler sun.
2. Dizilerin orijinal (İngilizce/Yerel) adlarını kullan.
3. SADECE GEÇERLİ BİR JSON ARRAY DÖNDÜR. Ek açıklama yazma.

Format:
[
  {
    "title": "Orijinal Dizi Adı (Örn: Succession)",
    "year": "2018",
    "reason": "Neden önerildi? (Kullanıcının DNA'sına veya sevdiği dizilere atıfta bulunarak kısa ve ilgi çekici bir açıklama)"
  }
]
`;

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
    traktTrendingResult,
    traktPopularResult,
    cfDrivenResult,
    embeddingKnnResult,
    crossDomainResult,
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
            }));
        } catch (e) {
          console.warn("[discover-keywords] failed", e);
          return [];
        }
      })(),

      // W19: Trakt trending — 6. paralel kaynak
      (async (): Promise<DiscoverResponseSeries[]> => {
        try {
          const items = await getTraktTrendingShows({ limit: 6 });
          const results: DiscoverResponseSeries[] = [];
          await Promise.all(
            items
              .filter((s) => typeof s.tmdbId === "number")
              .map(async (s) => {
                const tmdbId = s.tmdbId as number;
                if (excludeSet.has(tmdbId)) return;
                const url = `${TMDB_BASE}/tv/${tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
                const data = await fetchJson(url);
                if (!data || !data.poster_path) return;
                results.push({
                  tmdbId,
                  title: data.name || data.original_name || s.title,
                  posterUrl: `${TMDB_IMG}${data.poster_path}`,
                  year: (data.first_air_date || String(s.year || ""))?.split("-")[0] || "",
                  overview: data.overview || "",
                  reason: "Trakt trending: şu an en çok izlenen diziler arasında.",
                  source: "trakt-trending" as const,
                });
              })
          );
          return results;
        } catch (e) {
          console.warn("[trakt-trending] failed", e);
          return [];
        }
      })(),

      // W19: Trakt popular — 7. paralel kaynak
      (async (): Promise<DiscoverResponseSeries[]> => {
        try {
          const items = await getTraktPopularShows({ limit: 4 });
          const results: DiscoverResponseSeries[] = [];
          await Promise.all(
            items
              .filter((s) => typeof s.tmdbId === "number")
              .map(async (s) => {
                const tmdbId = s.tmdbId as number;
                if (excludeSet.has(tmdbId)) return;
                const url = `${TMDB_BASE}/tv/${tmdbId}?api_key=${tmdbKey}&language=tr-TR`;
                const data = await fetchJson(url);
                if (!data || !data.poster_path) return;
                results.push({
                  tmdbId,
                  title: data.name || data.original_name || s.title,
                  posterUrl: `${TMDB_IMG}${data.poster_path}`,
                  year: (data.first_air_date || String(s.year || ""))?.split("-")[0] || "",
                  overview: data.overview || "",
                  reason: "Trakt popular: Trakt topluluğunun en beğendiği diziler.",
                  source: "trakt-popular" as const,
                });
              })
          );
          return results;
        } catch (e) {
          console.warn("[trakt-popular] failed", e);
          return [];
        }
      })(),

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
    ]);

  const aiSuggestions = aiSuggestionsResult.status === "fulfilled" ? aiSuggestionsResult.value : [];
  const tmdbRecsItems = tmdbRecsResult.status === "fulfilled" ? tmdbRecsResult.value : [];
  const tmdbSimilarItems = tmdbSimilarResult.status === "fulfilled" ? tmdbSimilarResult.value : [];
  const traktRawItems = traktRecsResult.status === "fulfilled" ? traktRecsResult.value : [];
  const discoverKwSeries: DiscoverResponseSeries[] = discoverKwResult.status === "fulfilled" ? discoverKwResult.value : [];
  const traktTrendingSeries: DiscoverResponseSeries[] = traktTrendingResult.status === "fulfilled" ? traktTrendingResult.value : [];
  const traktPopularSeries: DiscoverResponseSeries[] = traktPopularResult.status === "fulfilled" ? traktPopularResult.value : [];
  // 2026-05: yeni kaynaklar
  const cfDerived: DerivedCandidate[] = cfDrivenResult.status === "fulfilled" ? cfDrivenResult.value : [];
  const embeddingDerived: DerivedCandidate[] = embeddingKnnResult.status === "fulfilled" ? embeddingKnnResult.value : [];
  const crossDomainDerived: DerivedCandidate[] = crossDomainResult.status === "fulfilled" ? crossDomainResult.value : [];

  console.log(
    "[series-discover:sources] AI:", aiSuggestions.length,
    "recs:", tmdbRecsItems.length,
    "sim:", tmdbSimilarItems.length,
    "trakt-rel:", (traktRawItems as TraktShow[]).length,
    "kw:", discoverKwSeries.length,
    "trend:", traktTrendingSeries.length,
    "pop:", traktPopularSeries.length,
    "CF:", cfDerived.length,
    "EMB:", embeddingDerived.length,
    "XD:", crossDomainDerived.length,
  );

  const totalDerivedCount = cfDerived.length + embeddingDerived.length + crossDomainDerived.length;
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
        geminiSeries.push({
          tmdbId: tmdbMatch.id,
          title: tmdbMatch.name || tmdbMatch.original_name || suggestion.title,
          posterUrl: `${TMDB_IMG}${tmdbMatch.poster_path}`,
          year: (tmdbMatch.first_air_date || suggestion.year)?.split("-")[0] || "",
          overview: tmdbMatch.overview || "",
          reason: suggestion.reason,
          source: "gemini",
        });
      }
    })
  );

  const recsSeries: DiscoverResponseSeries[] = tmdbRecsItems
    .filter((it) => !excludeSet.has(it.id))
    .map((it) =>
      tmdbToSeries(
        it,
        "TMDB algoritması: senin favori dizilerini sevenler bunu da yüksek puanlamış.",
        "tmdb-recs"
      )
    )
    .filter((m): m is DiscoverResponseSeries => m !== null);

  const similarSeries: DiscoverResponseSeries[] = tmdbSimilarItems
    .filter((it) => !excludeSet.has(it.id))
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
    excludeSet
  );

  // 2026-05: 3 yeni kaynağı TMDB ile zenginleştir — paralel.
  const [cfSeriesItems, embeddingSeriesItems, crossDomainSeriesItems] = await Promise.all([
    enrichDerivedAsSeries(cfDerived, tmdbKey, excludeSet, "cf-neighbors"),
    enrichDerivedAsSeries(embeddingDerived, tmdbKey, excludeSet, "embedding-knn"),
    enrichDerivedAsSeries(crossDomainDerived, tmdbKey, excludeSet, "cross-domain"),
  ]);

  console.log(
    "[series-discover:enriched] CF:", cfSeriesItems.length,
    "EMB:", embeddingSeriesItems.length,
    "XD:", crossDomainSeriesItems.length,
  );

  // ─── Dedup union + kaynak karıştırma ────────────────────────────────────
  // 2026-05: kullanıcı-verisi-tabanlı kaynaklar (cf/embedding/xd) garantili öne;
  // AI + TMDB recs/sim aralara serpiştirilir.
  const seen = new Set<number>();
  const candidatesRaw: DiscoverResponseSeries[] = [];

  const interleave = [
    // İlk dalga (15 garanti slot) — user-verisi öncelikli
    ...cfSeriesItems.slice(0, 4),
    ...embeddingSeriesItems.slice(0, 3),
    ...crossDomainSeriesItems.slice(0, 2),
    ...geminiSeries.slice(0, 4),
    ...recsSeries.slice(0, 2),
    ...similarSeries.slice(0, 2),
    ...traktSeries.slice(0, 1),
    ...discoverKwSeries.slice(0, 2),
    // İkinci dalga — kalan tüm adaylar (havuz büyüsün, scorer + MMR seçsin)
    ...cfSeriesItems.slice(4),
    ...embeddingSeriesItems.slice(3),
    ...crossDomainSeriesItems.slice(2),
    ...geminiSeries.slice(4),
    ...recsSeries.slice(2),
    ...similarSeries.slice(2),
    ...traktSeries.slice(1),
    ...discoverKwSeries.slice(2),
    ...traktTrendingSeries,
    ...traktPopularSeries,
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
  };

  const variant = assignVariant(user.id);
  const candidates: DiscoverCandidate[] = candidatesRaw.map((m, idx) => {
    const isAi = m.source === "gemini";
    const aiRankInPool = isAi ? geminiSeries.findIndex((g) => g.tmdbId === m.tmdbId) : -1;
    const extPool =
      m.source === "tmdb-recs"
        ? recsSeries
        : m.source === "trakt-related"
        ? traktSeries
        : m.source === "tmdb-discover-keywords"
        ? discoverKwSeries
        : m.source === "trakt-trending"
        ? traktTrendingSeries
        : m.source === "trakt-popular"
        ? traktPopularSeries
        : m.source === "cf-neighbors"
        ? cfSeriesItems
        : m.source === "embedding-knn"
        ? embeddingSeriesItems
        : m.source === "cross-domain"
        ? crossDomainSeriesItems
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
  });

  const final: DiscoverResponseSeries[] = ranked
    .map((c) => ({
      ...(c.item as unknown as DiscoverResponseSeries),
      scoreBreakdown: c.scoreBreakdown,
    }))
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
