/**
 * FAZ 5.3-5.5 — Discover endpoint'leri için ortak skorlama + re-rank + bandit pipeline.
 *
 * Mevcut discover endpoint'lerindeki AI + TMDB hibrit aday üretim mantığını
 * BOZMAZ — bu pipeline final aşamada çağrılır:
 *   candidates → applyHybridScoring → bandit exploration → top-N
 *
 * Sinyaller (mevcut altyapıdaki neyi varsa kullanır):
 *   - embedding (varsa user_centroid + item embedding ile cosine)
 *   - person_signature_sim (FAZ 2-A2: yönetmen affinity sinyali)
 *   - cross_domain_signal (FAZ 2-A2: çapraz domain komşuluk sinyali)
 *   - external_score (TMDB kaynaklı item'lar daha yüksek)
 *   - ai_curation_score (AI önerdiyse rank'a göre)
 *   - novelty (user history'de yoksa daha yüksek)
 *
 * Eksik sinyaller default 0 — hybridScore zaten clamp + weight uyguluyor.
 */

import {
  hybridScore,
  hybridScoreBreakdown,
  decadeMatchScore,
  WEIGHTS_BY_VARIANT,
  DEFAULT_WEIGHTS,
  type HybridScoreInput,
  type HybridScoreWeights,
} from "./hybridScorer";
import { getTmdbWatchProvidersBatch } from "@/lib/external/tmdb";
import { mmrRerank, type MmrCandidate } from "./mmr";
import {
  pickExplorationItems,
  createBanditStore,
  type ArmStats,
} from "./bandit";
import { getUserCentroid, type EmbeddingScope } from "@/lib/cache/embeddings";
import { getEmbeddingsBatch } from "@/lib/embeddings/store";
import { cfScoreBatch } from "./cf";
import { getUserTopPersons } from "./personSignature";
import {
  userCentroidUniversalCached,
} from "@/lib/cache/centroidCache";
import {
  findCrossDomainNeighbors,
  type CrossDomainNeighbor,
  type MediaScope,
} from "./crossDomain";
import { withTimeout } from "@/lib/util/withTimeout";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cosineSimilarity } from "./cosine";
import { applyProfileGate, type ScoredCandidateForGate } from "./profileRelevanceGate";
import { applyAntiSpamFilters, type AntiSpamCandidate } from "./antiSpam";
import { normalizeGenreToId, TMDB_GENRE_NAMES } from "./genreAffinity";
import { geminiRerank } from "./geminiReranker";
import { aiOutlierGate, buildDnaSummary, type OutlierGateCandidate } from "./aiOutlierGate";
import { computeFavoritesCentroid } from "@/lib/profile/favorites";
import { favoritesMatchScore } from "@/lib/profile/favoritesMatch";
import { compatibilityPercent } from "./compatibility";

/** Wave 10 — skor bileşen dökümü. */
export interface ScoreBreakdown {
  embedding: number;
  person: number;
  crossDomain: number;
  cf: number;
  external: number;
  ai: number;
  novelty: number;
  qualityMultiplier: number;
  /** W19: Kullanıcının decade dağılımına göre eğilim skoru (0-1). Opsiyonel — geriye uyumlu. */
  decadeMatch?: number;
  /** W19: Kullanıcının abone olduğu platformda mevcut mu (0 veya 1). Opsiyonel — geriye uyumlu. */
  streamingMatch?: number;
  /** 2026-05: Kanonik tag frequency-weighted recall (0-1). */
  themeMatch?: number;
  /** Faz 2: favori centroid yakınlığı katkısı. */
  favoritesMatch?: number;
}

/** Wave 10 — Discover filter/sort seçenekleri. */
export interface DiscoverFilters {
  genres?: string[];
  sort?: "ai" | "imdb" | "year-new" | "year-old" | "random";
  minImdbRating?: number;
  yearRange?: [number, number];
  /** 2026-05: Anahtar Kelimeler sekmesinden gelen kanonik tag filtresi */
  themes?: string[];
}

/** Bir aday item — minimal jenerik shape. */
export interface DiscoverCandidate {
  /** Frontend'e dönecek item — pipeline shape'i ile uğraşmaz, opaque. */
  item: Record<string, unknown>;
  /** Skorlama için extId (örn movie için "tmdbId" string). */
  extId: string;
  /** Adayın hangi kanaldan geldiği — bandit arm + scoring sinyali. */
  source: "ai" | "external" | "cf" | "cross_domain" | "person" | "cold_start";
  /** AI kaynaklıysa AI'nın orijinal rank'ı (0 = en yüksek). */
  aiRank?: number;
  /** TMDB / external sıralamasındaki rank (0 = en yüksek). */
  externalRank?: number;
  /**
   * FAZ 6-A: OMDb kalite çarpanı (0-1).
   * imdbRating + Metascore ortalaması. Undefined ise 1.0 olarak ele alınır (nötr).
   * Formül: finalScore *= (0.8 + 0.4 * qualityBoost) → [0.8x, 1.2x] aralığı.
   */
  qualityBoost?: number;
  /** Wave 10 — skor bileşen dökümü (rank sonrası eklenir). */
  scoreBreakdown?: ScoreBreakdown;
  /** T10/Gate — raw unweighted similarity signals for relevance gate */
  rawSignals?: {
    embedding: number;
    person: number;
    crossDomain: number;
    cf: number;
    genreMatch: number;
    customList: number;
    tagOverlap: number;
    /** 2026-05: kanonik tag recall sinyali */
    themeMatch: number;
  };
}

export interface DiscoverPipelineOptions {
  /** Kullanıcı ID — user_centroid lookup için. */
  userId: string;
  /** Hangi domain — embedding lookup için. */
  scope: EmbeddingScope;
  /** Kullanıcı tarafından zaten görülmüş extId'ler — novelty hesabı için. */
  userHistoryExtIds?: string[];
  /** Kullanıcının rating verdiği item'lar — cf_score için. */
  userRatings?: Array<{ extId: string; rating: number }>;
  /** Variant — weights paketi seçer. */
  variant?: keyof typeof WEIGHTS_BY_VARIANT;
  /** Final liste uzunluğu (default 15). */
  finalSize?: number;
  /** Bandit ile keşif item sayısı (default 2). 0 → bandit kapalı. */
  explorationCount?: number;
  /** In-memory bandit store — process boyunca yaşar; opsiyonel verilebilir. */
  banditStore?: Map<string, ArmStats>;
  /** Wave 10 — filter/sort seçenekleri. */
  filters?: DiscoverFilters;
  /** 2026-05: Anahtar Kelimeler sekmesinden seçilen kanonik temalar */
  selectedThemes?: string[];
  /** T1/T8/T9: UserTasteProfile — post-scoring gate ve anti-spam için. */
  userTasteProfile?: import("./userTasteProfile").UserTasteProfile;
}

/** Sadece bu modül için process-wide default bandit store. */
const DEFAULT_BANDIT = createBanditStore();

/**
 * Wave 10 — Genre, IMDb ve yıl filtrelerini uygular (rank öncesi).
 * Graceful: item'da field yoksa pass (exclude etme).
 */
export function applyFilters(
  candidates: DiscoverCandidate[],
  filters?: DiscoverFilters,
): DiscoverCandidate[] {
  if (!filters) return candidates;
  const { genres, minImdbRating, yearRange } = filters;

  // Pre-normalize filter genres to their IDs to avoid doing it per-candidate
  const filterGenreIds = (genres && genres.length > 0)
    ? genres.map((g) => normalizeGenreToId(g)).filter((id): id is number => id !== null)
    : [];

  return candidates.filter((c) => {
    const item = c.item as Record<string, unknown>;

    // Genre filter
    if (filterGenreIds.length > 0) {
      // Check both genre_ids and genres keys, which can be arrays of number/string/object.
      const rawCandidateGenres = (Array.isArray(item.genre_ids)
        ? item.genre_ids
        : Array.isArray(item.genres)
        ? item.genres
        : []) as unknown[];

      const candidateGenreIds = rawCandidateGenres
        .map((g) => {
          if (g && typeof g === "object" && "id" in g) {
            return normalizeGenreToId((g as Record<string, unknown>).id);
          }
          if (g && typeof g === "object" && "name" in g) {
            return normalizeGenreToId((g as Record<string, unknown>).name);
          }
          return normalizeGenreToId(g);
        })
        .filter((gid): gid is number => gid !== null);

      if (candidateGenreIds.length === 0) {
        // If there's an active genre filter but candidate has no detectable genres, exclude it
        return false;
      }

      const hasMatch = filterGenreIds.some((gId) => candidateGenreIds.includes(gId));
      if (!hasMatch) return false;
    }

    // minImdbRating filter — null/undefined → pass
    if (typeof minImdbRating === "number") {
      const imdb = item.imdbRating as number | null | undefined;
      if (imdb != null && imdb < minImdbRating) return false;
    }

    // yearRange filter — null/undefined → pass
    if (yearRange) {
      const yearStr = item.year as string | undefined;
      if (yearStr) {
        const year = parseInt(yearStr, 10);
        if (!isNaN(year)) {
          if (year < yearRange[0] || year > yearRange[1]) return false;
        }
      }
    }

    return true;
  });
}

/**
 * Wave 10 — Sıralama uygular (rank sonrası, scoreBreakdown score ile uyumlu).
 */
function applySort(
  scored: Array<{ cand: DiscoverCandidate; score: number }>,
  sort?: DiscoverFilters["sort"],
): Array<{ cand: DiscoverCandidate; score: number }> {
  if (!sort || sort === "ai") {
    // Default: hybrid score DESC
    return scored.sort((a, b) => b.score - a.score);
  }

  if (sort === "imdb") {
    return scored.sort((a, b) => {
      const aImdb = a.cand.item.imdbRating as number | null | undefined;
      const bImdb = b.cand.item.imdbRating as number | null | undefined;
      const aScore = aImdb != null ? aImdb / 10 : 0.5;
      const bScore = bImdb != null ? bImdb / 10 : 0.5;
      return bScore - aScore;
    });
  }

  if (sort === "year-new") {
    return scored.sort((a, b) => {
      const aYear = parseInt((a.cand.item.year as string) || "0", 10) || 0;
      const bYear = parseInt((b.cand.item.year as string) || "0", 10) || 0;
      return bYear - aYear;
    });
  }

  if (sort === "year-old") {
    return scored.sort((a, b) => {
      const aYear = parseInt((a.cand.item.year as string) || "9999", 10) || 9999;
      const bYear = parseInt((b.cand.item.year as string) || "9999", 10) || 9999;
      return aYear - bYear;
    });
  }

  if (sort === "random") {
    return scored.sort(() => Math.random() - 0.5);
  }

  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Discover pipeline.
 *
 * Akış:
 *  1. User centroid + item embedding'leri çek (varsa)
 *  2. CF skorları hesapla (history + embeddings varsa)
 *  3. Her aday için sinyalleri topla
 *  4. hybridScore ile sırala
 *  5. Bandit exploration: source'lara göre N item rotasyon
 *  6. Top finalSize döndür
 *
 * Hata yutucu: herhangi bir sinyal alınamazsa default 0 ile devam.
 */
export async function rankDiscoverCandidates(
  candidates: DiscoverCandidate[],
  opts: DiscoverPipelineOptions,
): Promise<DiscoverCandidate[]> {
  if (candidates.length === 0) return [];

  // Wave 17: Anti-repetition — son 30 günde gösterilenleri exclude et
  const sb = getSupabaseAdmin();
  if (sb) {
    const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
    let recentShownRes: { data: Array<{ ext_id: string }> | null } = { data: null };
    try {
      recentShownRes = await sb
        .from("shown_recommendations")
        .select("ext_id")
        .eq("user_id", opts.userId)
        .eq("scope", opts.scope)
        .gte("shown_at", cutoff)
        .limit(1000);
    } catch {
      // Best-effort — silently ignore
    }

    if (recentShownRes.data && recentShownRes.data.length > 0) {
      const recentlyShownIds = new Set(
        recentShownRes.data.map((r: { ext_id: string }) => String(r.ext_id))
      );
      // Merge with userHistoryExtIds (novelty set) — exclude from candidates
      candidates = candidates.filter((c) => !recentlyShownIds.has(String(c.extId)));
    }
  }

  // Wave 10: genre + imdb + year filtrelerini rank öncesi uygula
  const filtered = applyFilters(candidates, opts.filters);
  const workCandidates = filtered.length > 0 ? filtered : candidates;

  const finalSize = opts.finalSize ?? 15;
  const explorationCount = opts.explorationCount ?? 2;
  const variant = opts.variant ?? "hybrid_full";
  // 2026-05: selectedThemes aktifken weight boost uygula
  const selectedThemes = opts.selectedThemes ?? opts.filters?.themes ?? [];
  let weights: HybridScoreWeights = WEIGHTS_BY_VARIANT[variant] ?? WEIGHTS_BY_VARIANT.hybrid_full;
  if (selectedThemes.length > 0) {
    // themeMatch ağırlığını 0.13 → 0.27'ye çıkar, diğerlerini proportional ölçekle
    const boostedThemeWeight = 0.27;
    const currentThemeWeight = weights.themeMatch ?? 0.13;
    const extra = boostedThemeWeight - currentThemeWeight;
    const nonThemeTotal = 1.0 - currentThemeWeight;
    const scale = nonThemeTotal > 0 ? (nonThemeTotal - extra) / nonThemeTotal : 1.0;
    weights = {
      ...weights,
      embedding: weights.embedding * scale,
      person: weights.person * scale,
      crossDomain: weights.crossDomain * scale,
      cf: weights.cf * scale,
      external: weights.external * scale,
      ai: weights.ai * scale,
      novelty: weights.novelty * scale,
      decadeMatch: weights.decadeMatch * scale,
      genreMatch: weights.genreMatch * scale,
      customList: weights.customList * scale,
      tagOverlap: 0,
      themeMatch: boostedThemeWeight,
    };
    console.log(`[discoverPipeline:THEME_BOOST] selectedThemes=[${selectedThemes.join(",")}] themeMatch weight boosted to ${boostedThemeWeight}`);
  }

  const historySet = new Set(opts.userHistoryExtIds ?? []);

  // 1. Centroid + embeddings + CF + person affinity + cross-domain (hepsi paralel, best-effort)
  const candidateExtIds = workCandidates.map((c) => c.extId);

  // Cross-domain için film/dizi scopelarında alternatif domainler dene
  const crossDomainScopes = buildCrossDomainScopes(opts.scope);

  // W13.1: 6 paralel göreve withTimeout sarmala — 8 sn içinde bitmeyen sinyaller fallback alır
  const [
    centroidRecord,
    embeddingBatchMap,
    cfScores,
    userTopDirectors,
    userTopActors,
    candidatePersonsMap,
    crossDomainNeighborMap,
  ] = await Promise.allSettled([
    // Kullanıcı embedding centroid'i
    withTimeout(
      getUserCentroid(opts.userId, opts.scope),
      8000,
      null as { embedding: number[]; sourceCount: number } | null,
    ),

    // W13.1: N+1 → tek batch sorgusu (50 aday = 50 query → 1 query)
    withTimeout(
      getEmbeddingsBatch(opts.scope, candidateExtIds),
      8000,
      new Map<string, number[]>(),
    ),

    // CF skorları (user rating varsa)
    // W20-fix: 375 film → 375 paralel DB sorgusu timeout! Top 50 yüksek puanlı ile sınırla
    withTimeout(
      opts.userRatings && opts.userRatings.length > 0
        ? (() => {
            const topRated = [...opts.userRatings]
              .sort((a, b) => b.rating - a.rating)
              .slice(0, 50);
            console.log("[discoverPipeline:CF] using", topRated.length, "of", opts.userRatings.length, "ratings for CF");
            return cfScoreBatch(topRated, opts.scope, candidateExtIds);
          })()
        : Promise.resolve(new Map<string, number>()),
      12000,
      new Map<string, number>(),
    ),

    // W20-fix: Kullanıcının top 20 yönetmen affinity listesi
    withTimeout(
      (opts.scope === "movie" || opts.scope === "series")
        ? getUserTopPersons(opts.userId, "director", 20)
        : Promise.resolve([] as Array<{ extId: string; affinityScore: number; interactionCount: number }>),
      8000,
      [] as Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    ),

    // W20-fix: Kullanıcının top 20 aktör affinity listesi (YENİ)
    withTimeout(
      (opts.scope === "movie" || opts.scope === "series")
        ? getUserTopPersons(opts.userId, "actor", 20)
        : Promise.resolve([] as Array<{ extId: string; affinityScore: number; interactionCount: number }>),
      8000,
      [] as Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    ),

    // W20-fix: Batch aday filmlerin yönetmen + oyuncu listesini çek (director + top 5 cast)
    // Timeout 15sn'ye çıkarıldı çünkü 80 film için TMDB API istekleri 8 saniyeyi sık sık aşıp boş map döndürüyor.
    withTimeout(
      (opts.scope === "movie" || opts.scope === "series")
        ? fetchCandidatePersons(opts.scope, candidateExtIds)
        : Promise.resolve(new Map<string, string[]>()),
      15000,
      new Map<string, string[]>(),
    ),

    // FAZ 2-A2: Cross-domain komşuluk haritası (extId → similarity)
    // 2026-05 fix: dna_profiles bazlı arama + embedding-bazlı fallback birleştirilir.
    // Yeni TMDB adaylarının DNA'sı olmadığı için sadece DNA bazlı arama 0 dönerdi.
    withTimeout(
      crossDomainScopes.length > 0
        ? buildCrossDomainNeighborMap(opts.userId, opts.scope as MediaScope, crossDomainScopes, candidateExtIds)
        : Promise.resolve(new Map<string, number>()),
      8000,
      new Map<string, number>(),
    ),
  ]).then((results) =>
    results.map((r) => (r.status === "fulfilled" ? r.value : null)),
  ) as [
    { embedding: number[]; sourceCount: number } | null,
    Map<string, number[]>,
    Map<string, number>,
    Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    Map<string, string[]>,
    Map<string, number>,
  ];

  const centroid = centroidRecord?.embedding ?? undefined;
  // W13.1: batch map null guard — withTimeout fallback new Map() döner
  const safeEmbeddingMap = embeddingBatchMap ?? new Map<string, number[]>();

  // W20-fix: Candidate embedding'ler DB'de yoksa on-the-fly üret (title+overview ile)
  // Bu, kütüphanede olmayan discover önerilerinin embedding sinyali almasını sağlar.
  if (centroid && centroid.length > 0) {
    const missingExtIds = candidateExtIds.filter((id) => !safeEmbeddingMap.has(id));
    console.log("[discoverPipeline:EMB] centroidDim:", centroid.length, "embMapSize:", safeEmbeddingMap.size, "missing:", missingExtIds.length);
    if (missingExtIds.length > 0) {
      try {
        const { embedTexts } = await import("@/lib/external/geminiEmbed");
        const { upsertEmbeddingsBatch } = await import("@/lib/cache/embeddings");

        // Her candidate'ın title + overview'ını kullanarak embed text oluştur
        const missingCandidates = workCandidates.filter((c) => missingExtIds.includes(c.extId));
        const texts = missingCandidates.map((c) => {
          const item = c.item as Record<string, unknown>;
          const title = (item.title ?? item.name ?? "") as string;
          const overview = (item.overview ?? item.reason ?? "") as string;
          const genres = Array.isArray(item.genres) ? (item.genres as string[]).join(", ") : "";
          const year = (item.year ?? item.releaseDate ?? "") as string;
          return `${title} (${year}). ${genres}. ${overview}`.slice(0, 1000);
        });

        console.log("[discoverPipeline:EMB] generating", texts.length, "embeddings, sample:", texts[0]?.slice(0, 80));

        // Batch embed (Gemini cache'li — 30 gün TTL)
        const vectors = await withTimeout(
          embedTexts(texts),
          15000, // Vercel cold start'ta 10s yetmeyebilir
          [] as number[][],
        );

        console.log("[discoverPipeline:EMB] vectors received:", vectors.length, "expected:", missingCandidates.length, "dim:", vectors[0]?.length ?? 0);

        if (vectors.length === missingCandidates.length) {
          const records: Array<{ scope: "movie" | "series"; extId: string; embedding: number[]; modelVersion: string; textUsed: string }> = [];
          for (let i = 0; i < missingCandidates.length; i++) {
            if (vectors[i] && vectors[i].length > 0) {
              safeEmbeddingMap.set(missingCandidates[i].extId, vectors[i]);
              records.push({
                scope: opts.scope as "movie" | "series",
                extId: missingCandidates[i].extId,
                embedding: vectors[i],
                modelVersion: "gemini-text-embedding-004-v1",
                textUsed: texts[i].slice(0, 500),
              });
            }
          }
          console.log("[discoverPipeline:EMB] stored", records.length, "embeddings in map, total map size:", safeEmbeddingMap.size);
          // Fire-and-forget: DB'ye kaydet (gelecek sefere cache hit olur)
          if (records.length > 0) {
            void upsertEmbeddingsBatch(records).catch((e) => {
              console.error("[discoverPipeline:EMB] upsert error:", e);
            });
          }
        }
      } catch (embErr) {
        console.error("[discoverPipeline:EMB] on-the-fly embedding FAILED:", embErr);
      }
    }
  } else {
    console.warn("[discoverPipeline:EMB] NO centroid found for user", opts.userId, "scope", opts.scope);
  }

  // W19: User decade distribution — letterboxd_stats.decadeDistribution alanından oku
  let decadeDist: Record<string, number> | null = null;
  if (sb) {
    try {
      const profileCache = await sb
        .from("user_profile_cache")
        .select("letterboxd_stats")
        .eq("user_id", opts.userId)
        .eq("scope", opts.scope === "series" ? "series" : "movies")
        .maybeSingle();
      const stats = profileCache.data?.letterboxd_stats as Record<string, unknown> | null | undefined;
      if (stats && typeof stats === "object" && "decadeDistribution" in stats) {
        decadeDist = stats["decadeDistribution"] as Record<string, number>;
      }
    } catch {
      // Best-effort — silently ignore
    }
  }

  // W19: User streaming prefs
  let userPlatforms: string[] = [];
  let region = "TR";
  if (sb) {
    try {
      const prefs = await sb
        .from("user_preferences")
        .select("streaming_providers, region")
        .eq("user_id", opts.userId)
        .maybeSingle();
      userPlatforms = (prefs.data?.streaming_providers as string[] | null) ?? [];
      region = (prefs.data?.region as string | null) ?? "TR";
    } catch {
      // Best-effort — silently ignore
    }
  }

  // W19: Batch fetch watch providers (sadece top 50 candidate — cost-aware)
  type TvScope = "movie" | "tv";
  let providersMap = new Map<number, import("@/lib/external/tmdb").TmdbWatchProviders | null>();
  if (userPlatforms.length > 0) {
    try {
      const top50 = workCandidates.slice(0, 50).map((c) => ({
        tmdbId: Number(c.extId),
        scope: (opts.scope === "series" ? "tv" : "movie") as TvScope,
      }));
      providersMap = await getTmdbWatchProvidersBatch(top50, region);
    } catch {
      // Best-effort — silently ignore
    }
  }

  // W20-fix: Yönetmen + Aktör affinity'lerini birleştirilmiş tek Map'e al
  // extId → affinityScore (0-1 normalleştirilmiş)
  const directorAffinityMap = buildDirectorAffinityMap(userTopDirectors ?? []);
  const actorAffinityMap = buildDirectorAffinityMap(userTopActors ?? []);
  // Birleşik person affinity map (max skor alınır)
  const personAffinityMap = new Map<string, number>();
  for (const [id, score] of directorAffinityMap) personAffinityMap.set(id, score);
  for (const [id, score] of actorAffinityMap) {
    personAffinityMap.set(id, Math.max(personAffinityMap.get(id) ?? 0, score));
  }

  // === 2026-05 FIX: Embedding-bazlı cross-domain fallback ===
  // dna_profiles tabanlı arama yalnızca user'ın zaten analiz ettiği filmlerle
  // eşleşir; yeni TMDB adayları için 0 döner. Burada user'ın diğer scope
  // (movie→series, series→movie) centroid'i ile aday embeddinglerini cosine'le
  // karşılaştırarak ek sinyal üretiyoruz.
  const crossDomainMap = crossDomainNeighborMap ?? new Map<string, number>();

  // 2026-05 FIX: Cross-domain'e same-scope centroid da ekle. Kullanıcının movie
  // centroid'i varken series centroid'i olmayabilir. Aynı scope centroid'i aday
  // embedding'leriyle karşılaştırmak da kuvvetli bir benzerlik sinyali verir.
  const cdScopesToTry: ("movie" | "series")[] = [
    ...crossDomainScopes.filter((s): s is "movie" | "series" => s === "movie" || s === "series"),
  ];
  // Same-scope centroid'i de ekle (cross-domain olarak da kullanılır)
  if (opts.scope === "movie" || opts.scope === "series") {
    cdScopesToTry.push(opts.scope as "movie" | "series");
  }
  // Deduplicate
  const uniqueScopes = [...new Set(cdScopesToTry)];

  if (uniqueScopes.length > 0 && safeEmbeddingMap.size > 0) {
    const embedCDPairs = await Promise.allSettled(
      uniqueScopes.map((targetScope) =>
        getUserCentroid(opts.userId, targetScope).catch(() => null),
      ),
    );
    let cdHits = 0;
    for (let si = 0; si < embedCDPairs.length; si++) {
      const r = embedCDPairs[si];
      if (r.status !== "fulfilled" || !r.value) {
        console.log(`[discoverPipeline:CD] scope=${uniqueScopes[si]} — centroid NOT FOUND`);
        continue;
      }
      const otherCentroid = r.value.embedding;
      if (!otherCentroid || otherCentroid.length === 0) continue;
      console.log(`[discoverPipeline:CD] scope=${uniqueScopes[si]} — centroid found, dim=${otherCentroid.length}, computing cosine for ${safeEmbeddingMap.size} candidates`);
      for (const cand of workCandidates) {
        const emb = safeEmbeddingMap.get(cand.extId);
        if (!emb || emb.length === 0 || emb.length !== otherCentroid.length) continue;
        // cosine -1..1 → 0..1
        const cos = cosineSimilarity(emb, otherCentroid);
        const sim = Math.max(0, Math.min(1, (cos + 1) / 2));
        const existing = crossDomainMap.get(cand.extId) ?? 0;
        if (sim > existing) {
          crossDomainMap.set(cand.extId, sim);
          cdHits++;
        }
      }
    }
    console.log(`[discoverPipeline:CD] crossDomainMap populated: ${crossDomainMap.size} entries, ${cdHits} updates`);
  }

  // === DIAGNOSTIC LOG (geçici, sonra silinir) ===
  // CF eşleşme analizi
  const safeCfScores = cfScores ?? new Map<string, number>();
  const cfNonZero = Array.from(safeCfScores.entries()).filter(([, v]) => v !== 0);

  // Person eşleşme analizi
  const safeCandPersonsMap = candidatePersonsMap ?? new Map<string, string[]>();
  const personMatches: string[] = [];
  for (const [candId, personIds] of safeCandPersonsMap.entries()) {
    for (const dirId of personIds) {
      if (personAffinityMap.has(dirId)) {
        personMatches.push(`${candId}→person:${dirId}(aff:${personAffinityMap.get(dirId)?.toFixed(2)})`);
      }
    }
  }

  const _diag = {
    userId: opts.userId,
    scope: opts.scope,
    variant,
    weights,
    candidateCount: workCandidates.length,
    centroidFound: !!centroid,
    centroidDim: centroid?.length ?? 0,
    embeddingMapSize: safeEmbeddingMap.size,
    cfScoresSize: safeCfScores.size,
    cfNonZeroCount: cfNonZero.length,
    cfNonZeroSample: cfNonZero.slice(0, 5).map(([k, v]) => `${k}:${v.toFixed(3)}`),
    topDirectorIds: (userTopDirectors ?? []).slice(0, 5).map((d) => d.extId),
    directorAffinityMapSize: directorAffinityMap.size,
    actorAffinityMapSize: actorAffinityMap.size,
    personAffinityMapSize: personAffinityMap.size,
    candidatePersonsMapSize: safeCandPersonsMap.size,
    personMatchCount: personMatches.length,
    personMatchSample: personMatches.slice(0, 8),
    crossDomainMapSize: crossDomainMap.size,
    crossDomainDnaSize: (crossDomainNeighborMap ?? new Map()).size,
    crossDomainNonZeroSample: Array.from(crossDomainMap.entries()).filter(([,v]) => v > 0.55).slice(0, 5).map(([k,v]) => `${k}:${v.toFixed(3)}`),
    decadeDistKeys: decadeDist ? Object.keys(decadeDist) : null,
    // T10 profil verileri
    hasTasteProfile: !!opts.userTasteProfile,
    tasteProfileGenreMapSize: opts.userTasteProfile?.genreAffinity.affinityMap.size ?? 0,
    negativeGenresCount: opts.userTasteProfile?.negativeProfile.dislikedGenres.size ?? 0,
    negativeDirectorsCount: opts.userTasteProfile?.negativeProfile.dislikedDirectors.size ?? 0,
    userTagCount: opts.userTasteProfile?.userTagFrequency.size ?? 0,
  };
  console.log("[discoverPipeline:DIAG]", _diag);
  // Geçici: ilk candidate'ın scoreBreakdown'ına _diag ekle ki client görsün
  (globalThis as unknown as { __SCORING_DIAG__?: typeof _diag }).__SCORING_DIAG__ = _diag;

  // 2026-05: batchLoadCanonicalTags — item_themes tablosundan tüm adayların kanonik tag'lerini çek
  let candidateTagsMap = new Map<string, string[]>();
  if (sb) {
    try {
      const scopeStr = opts.scope === "series" ? "series" : "movie";
      const { data: tagRows } = await sb
        .from("item_themes")
        .select("ext_id, canonical_tag")
        .eq("scope", scopeStr)
        .in("ext_id", candidateExtIds);
      if (tagRows && tagRows.length > 0) {
        for (const row of tagRows) {
          const extId = String(row.ext_id);
          const existing = candidateTagsMap.get(extId) ?? [];
          existing.push(row.canonical_tag as string);
          candidateTagsMap.set(extId, existing);
        }
      }
      console.log(`[discoverPipeline:THEME] batchLoadCanonicalTags loaded ${candidateTagsMap.size} items with tags`);
    } catch (err) {
      console.warn("[discoverPipeline:THEME] batchLoadCanonicalTags error:", err);
    }
  }

  // 2026-05: selectedThemes inject — profile'un userCanonicalTagFrequency'ına çok yüksek ağırlık ekle
  if (selectedThemes.length > 0 && opts.userTasteProfile) {
    for (const theme of selectedThemes) {
      opts.userTasteProfile.userCanonicalTagFrequency.set(
        theme,
        (opts.userTasteProfile.userCanonicalTagFrequency.get(theme) ?? 0) + 9999
      );
    }
  }

  // 2026-05: AI Outlier Gate — selectedThemes set olduğunda her aday için Gemini ile tema doğrulama
  // Pass=false dönen adayların themeMatch sinyali *= 0.3 ile yumuşak cezalandırılır (eleme yapılmaz).
  // 24h cache'li, Flash-lite, ~$0.0004/discover. Sadece selectedThemes set + ≥30 aday durumunda tetiklenir.
  let outlierMap: Map<string, { pass: boolean; reason: string }> = new Map();
  if (selectedThemes.length > 0 && workCandidates.length >= 30 && opts.userTasteProfile) {
    try {
      const outlierCandidates: OutlierGateCandidate[] = workCandidates.map((c) => {
        const itemData = c.item as Record<string, unknown>;
        const rawCandGenres = (Array.isArray(itemData.genre_ids) ? itemData.genre_ids : Array.isArray(itemData.genres) ? itemData.genres : []) as unknown[];
        const genreNames = rawCandGenres
          .map((g) => (typeof g === "number" ? TMDB_GENRE_NAMES[g] : typeof g === "string" ? g : undefined))
          .filter((g): g is string => Boolean(g));
        const itemYear = parseItemYear(itemData);
        return {
          extId: c.extId,
          title: (itemData.title ?? itemData.name ?? "") as string,
          year: itemYear ?? undefined,
          overview: (itemData.overview ?? "") as string,
          genres: genreNames,
          director: itemData.directorName as string | undefined,
        };
      });
      const dnaSummary = buildDnaSummary(opts.userTasteProfile.dna as Parameters<typeof buildDnaSummary>[0]);
      outlierMap = await aiOutlierGate({
        candidates: outlierCandidates,
        selectedThemes,
        userDnaSummary: dnaSummary,
        scope: opts.scope === "series" ? "series" : "movie",
      });
    } catch (err) {
      console.warn("[discoverPipeline:OUTLIER_GATE] failed, defaulting to pass-all:", err instanceof Error ? err.message : err);
    }
  }

  // Faz 2 — Favori uyum sinyali: kullanıcının 4 favorisinin DNA centroid'i + aday DNA'ları.
  // Yalnız film/dizi scope'unda ve kullanıcının (DNA'lı) favorisi varsa hesaplanır.
  const favScope: "movies" | "series" = opts.scope === "series" ? "series" : "movies";
  const favCentroidResult =
    opts.scope === "movie" || opts.scope === "series"
      ? await computeFavoritesCentroid(opts.userId, favScope).catch(() => null)
      : null;
  const favCentroidAxes =
    (favCentroidResult?.centroid as Record<string, number> | undefined) ?? null;

  // Aday DNA'larını dna_profiles'tan batch yükle (8 eksen) — favoritesMatch için.
  const candDnaMap = new Map<string, Record<string, number>>();
  if (favCentroidAxes) {
    const sbDna = getSupabaseAdmin();
    if (sbDna) {
      const mediaType = opts.scope === "series" ? "series" : "movie";
      const extIds = workCandidates.map((c) => c.extId);
      for (let i = 0; i < extIds.length; i += 500) {
        const chunk = extIds.slice(i, i + 500);
        const { data } = await sbDna
          .from("dna_profiles")
          .select("external_id, dna")
          .eq("media_type", mediaType)
          .in("external_id", chunk);
        for (const row of (data ?? []) as Array<{ external_id: string; dna: Record<string, number> | null }>) {
          if (row.dna && typeof row.dna === "object") candDnaMap.set(row.external_id, row.dna);
        }
      }
    }
  }

  // 2. Her aday için skor hesapla
  const aiMax = Math.max(...workCandidates.map((c) => c.aiRank ?? -1), 0);
  const externalMax = Math.max(...workCandidates.map((c) => c.externalRank ?? -1), 0);

  const scored: Array<{ cand: DiscoverCandidate; score: number }> = workCandidates.map(
    (cand) => {
      // W13.1: Map lookup yerine batch map'ten O(1) erişim
      const candidateEmbedding = safeEmbeddingMap.get(cand.extId) ?? undefined;

      // ai_curation: rank ne kadar düşükse skor o kadar yüksek
      const aiCuration =
        cand.source === "ai" && typeof cand.aiRank === "number" && aiMax > 0
          ? 1 - cand.aiRank / Math.max(aiMax, 1)
          : 0;

      // external_score: TMDB recs ve similar yüksek baseline (kanonik popülasyon sinyali)
      let externalScore = 0;
      if (cand.source === "external") {
        const rank = cand.externalRank ?? 0;
        externalScore = externalMax > 0 ? 1 - rank / Math.max(externalMax, 1) : 0.7;
      } else if (cand.source === "ai") {
        externalScore = 0.3;
      }

      // novelty: history'de yoksa 1, varsa 0.2
      const novelty = historySet.has(cand.extId) ? 0.2 : 1;

      // cf_score (varsa)
      const cf = (cfScores ?? new Map<string, number>()).get(cand.extId) ?? 0;

      // FAZ 2-A2: person_signature_sim — adayın yönetmeni kullanıcının affinity listesinde mi?
      const personSignatureSim = computePersonSim(cand.extId, candidatePersonsMap ?? new Map(), personAffinityMap);

      // FAZ 2-A2: cross_domain_signal — aday cross-domain komşu listesinde mi?
      // 2026-05 fix: dna_profiles bazlı + embedding-bazlı birleştirilmiş map.
      const crossDomainSignal = crossDomainMap.get(cand.extId) ?? 0;

      // W19: decade match — user letterboxd decade dağılımına göre skor
      const itemYear = parseItemYear(cand.item);
      const decadeMatch = decadeMatchScore(itemYear, decadeDist);

      // ═══ T10: Yeni sinyalleri profil verisinden hesapla ═══
      const itemData = cand.item as Record<string, unknown>;
      const rawCandidateGenres = (Array.isArray(itemData.genre_ids) ? itemData.genre_ids : Array.isArray(itemData.genres) ? itemData.genres : []) as unknown[];
      const candidateGenres = rawCandidateGenres
        .map((g) => normalizeGenreToId(g))
        .filter((gid): gid is number => gid !== null);

      let genreMatchScore = 0;
      let customListMatchScore = 0;
      let tagOverlapScore = 0;
      let themeMatchScore = 0;
      let negativePenaltyScore = 1.0; // default: ceza yok

      if (opts.userTasteProfile) {
        const tp = opts.userTasteProfile;

        // T3: Genre affinity — adayın genre'ları kullanıcının top genre'larıyla eşleşiyor mu?
        if (candidateGenres.length > 0 && tp.genreAffinity.affinityMap.size > 0) {
          let maxGenreAff = 0;
          for (const gid of candidateGenres) {
            const aff = tp.genreAffinity.affinityMap.get(gid);
            if (aff !== undefined && aff > maxGenreAff) maxGenreAff = aff;
          }
          genreMatchScore = maxGenreAff;
        }

        // T6: Custom list high-trust match
        const dirId = (itemData.directorId ?? "") as string;
        const castIds = (Array.isArray(itemData.castIds) ? itemData.castIds : []) as string[];
        if (tp.customListNames.length > 0) {
          // 2026-05 — Karesel affinity (sum-based), eski 0-10 eşiği anlamsız → top-K.
          // tp.topDirectors zaten affinity_score desc sıralı, ilk 5 director + ilk 8 actor high-trust.
          const htDirs = new Set(tp.topDirectors.slice(0, 5).map(d => d.extId));
          const htActors = new Set(tp.topActors.slice(0, 8).map(a => a.extId));
          if (dirId && htDirs.has(dirId)) customListMatchScore = 1.0;
          for (const aid of castIds) {
            if (htActors.has(aid)) { customListMatchScore = 1.0; break; }
          }
        }

        // T6: Tag overlap (Jaccard) — DNA tag benzerliği
        const candTags: string[] = [];
        if (Array.isArray(itemData.atmosphere)) candTags.push(...itemData.atmosphere as string[]);
        if (Array.isArray(itemData.themes)) candTags.push(...itemData.themes as string[]);
        if (candTags.length === 0 && typeof itemData.overview === "string") {
          // Fallback: overview'dan basit keyword'ler
          const words = (itemData.overview as string).toLowerCase().split(/\s+/).filter(w => w.length > 4).slice(0, 10);
          candTags.push(...words);
        }
        if (candTags.length > 0 && tp.userTagFrequency.size > 0) {
          const userTopTags = new Set(
            [...tp.userTagFrequency.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 20)
              .map(([tag]) => tag.toLowerCase())
          );
          const candSet = new Set(candTags.map(t => t.toLowerCase()));
          let intersection = 0;
          for (const t of candSet) { if (userTopTags.has(t)) intersection++; }
          const union = new Set([...candSet, ...userTopTags]).size;
          tagOverlapScore = union > 0 ? intersection / union : 0;
        }

        // T2: Negative profile penalty — disliked genres/directors cezası
        if (tp.negativeProfile.dislikedGenres.size > 0 || tp.negativeProfile.dislikedDirectors.size > 0) {
          let penalties = 0;
          let penaltyChecks = 0;
          // Genre penalty
          for (const gid of candidateGenres) {
            const conf = tp.negativeProfile.dislikedGenres.get(gid);
            if (conf !== undefined && conf >= 0.5) {
              penalties += conf;
              penaltyChecks++;
            }
          }
          // Director penalty
          if (dirId) {
            if (tp.negativeProfile.dislikedDirectors.has(dirId)) {
              penalties += 1.0; // Set olduğu için max ceza
              penaltyChecks++;
            }
          }
          // Normalize: 0 penalty → 1.0 (no effect), max penalty → 0.0
          if (penaltyChecks > 0) {
            negativePenaltyScore = Math.max(0, 1.0 - (penalties / penaltyChecks));
          }
        }

        // 2026-05: themeMatch — kanonik tag frequency-weighted recall
        if (tp.userCanonicalTagFrequency && tp.userCanonicalTagFrequency.size > 0) {
          const candTags = candidateTagsMap.get(cand.extId) ?? [];
          if (candTags.length > 0) {
            const userTopSet = new Set(
              [...tp.userCanonicalTagFrequency.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 15)
                .map(([t]) => t)
            );
            let matchedFreq = 0;
            let totalFreq = 0;
            for (const [tag, freq] of tp.userCanonicalTagFrequency.entries()) {
              if (userTopSet.size > 0 && !userTopSet.has(tag)) continue;
              totalFreq += freq;
              if (candTags.includes(tag)) matchedFreq += freq;
            }
            themeMatchScore = totalFreq > 0 ? matchedFreq / totalFreq : 0;

            // 2026-05: AI Outlier Gate yumuşak ceza — AI "bu tema bu filme uymaz" dediyse skor düşür
            const outlierResult = outlierMap.get(cand.extId);
            if (outlierResult && outlierResult.pass === false) {
              themeMatchScore *= 0.3;
            }
          }
        }
      }

      // Faz 2 — favori centroid yakınlığı (aday DNA'sı varsa, 0-1 normalize)
      let favoritesMatchNorm = 0;
      if (favCentroidAxes) {
        const candDna = candDnaMap.get(cand.extId);
        const fm = candDna ? favoritesMatchScore(candDna, favCentroidAxes) : null;
        if (fm) favoritesMatchNorm = fm.score / 100;
      }

      const input: HybridScoreInput = {
        candidateEmbedding,
        userCentroid: centroid,
        cfScore: cf,
        externalScore,
        aiCurationScore: aiCuration,
        novelty,
        personSignatureSim,
        crossDomainSignal,
        decadeMatch,
        genreMatch: genreMatchScore,
        customListMatch: customListMatchScore,
        tagOverlap: tagOverlapScore,
        themeMatch: themeMatchScore,
        favoritesMatch: favoritesMatchNorm,
        negativePenalty: negativePenaltyScore,
      };

      // FAZ 6-A: OMDb kalite çarpanı — [0.8x, 1.2x] aralığı.
      // qualityBoost undefined → varsayılan 0.5 → çarpan 1.0 (değişiklik yok).
      const qualityMultiplier = 0.8 + 0.4 * (cand.qualityBoost ?? 0.5);

      // Wave 10: scoreBreakdown — hybridScoreBreakdown ile bileşenleri çıkar
      const breakdown = hybridScoreBreakdown(input, weights);

      // W19: streaming boost — kullanıcının platformunda mevcut ise %15 bonus
      const providers = providersMap.get(Number(cand.extId));
      const itemPlatforms = providers?.flatrate?.map((p) => p.provider_name) ?? [];
      const hasStreamingMatch = userPlatforms.length > 0 && itemPlatforms.some((p) => userPlatforms.includes(p));
      const streamingMultiplier = hasStreamingMatch ? 1.15 : 1.0;

      const finalScore = breakdown.final * qualityMultiplier * streamingMultiplier;

      let embSim = 0;
      if (candidateEmbedding && centroid && candidateEmbedding.length === centroid.length && candidateEmbedding.length > 0) {
        embSim = Math.max(0, Math.min(1, (cosineSimilarity(candidateEmbedding, centroid) + 1) / 2));
      }

      // Faz 2 — kullanıcı-dostu uygunluk yüzdesi (sıralamayı bozmaz, türetilmiş)
      const compatibility = compatibilityPercent(finalScore);

      // Candidate'e scoreBreakdown ekle. item'a compatibility + ham sinyaller eklenir
      // (frontend "neden" rozetini gösterebilsin).
      const candWithBreakdown: DiscoverCandidate = {
        ...cand,
        item: {
          ...cand.item,
          compatibility,
          matchSignals: {
            person: personSignatureSim,
            favoritesMatch: favoritesMatchNorm,
            embedding: embSim,
            themeMatch: themeMatchScore,
            genreMatch: genreMatchScore,
          },
        },
        scoreBreakdown: {
          embedding: breakdown.components.embedding,
          person: breakdown.components.person,
          crossDomain: breakdown.components.crossDomain,
          cf: breakdown.components.cf,
          external: breakdown.components.external,
          ai: breakdown.components.ai,
          novelty: breakdown.components.novelty,
          qualityMultiplier,
          decadeMatch: breakdown.components.decadeMatch,
          streamingMatch: hasStreamingMatch ? 1 : 0,
          themeMatch: breakdown.components.themeMatch,
          favoritesMatch: breakdown.components.favoritesMatch,
        },
        rawSignals: {
          embedding: embSim,
          person: personSignatureSim,
          crossDomain: crossDomainSignal,
          cf: cf,
          genreMatch: genreMatchScore,
          customList: customListMatchScore,
          tagOverlap: tagOverlapScore,
          themeMatch: themeMatchScore,
        },
      };

      return { cand: candWithBreakdown, score: finalScore };
    },
  );

  // 3. Wave 10: sort uygula (default "ai" → hybrid score DESC)
  const sortedScored = applySort(scored, opts.filters?.sort);
  const sorted = sortedScored.map((s) => s.cand);

  // Dedup by extId (her item bir kere)
  const seen = new Set<string>();
  const deduped: DiscoverCandidate[] = [];
  for (const c of sorted) {
    if (seen.has(c.extId)) continue;
    seen.add(c.extId);
    deduped.push(c);
  }

  // T8: Post-scoring Profile Relevance Gate
  // Profil sinyali olmayan adayları eler (cold start'ta disabled).
  let gated = deduped;
  if (opts.userTasteProfile) {
    const gateInput: ScoredCandidateForGate[] = deduped.map(c => ({
      extId: c.extId,
      directorId: safeCandPersonsMap.get(c.extId)?.[0] ?? (c.item as Record<string, unknown>).directorId as string | undefined,
      genres: (Array.isArray(c.item.genre_ids) ? c.item.genre_ids : Array.isArray(c.item.genres) ? c.item.genres : []) as number[],
      year: parseItemYear(c.item) ?? undefined,
      voteAverage: (c.item as Record<string, unknown>).vote_average as number | undefined ?? (c.item as Record<string, unknown>).voteAverage as number | undefined,
      voteCount: (c.item as Record<string, unknown>).vote_count as number | undefined ?? (c.item as Record<string, unknown>).voteCount as number | undefined,
      qualityBoost: c.qualityBoost,
      signals: {
        person: c.rawSignals?.person ?? 0,
        cf: c.rawSignals?.cf ?? 0,
        embedding: c.rawSignals?.embedding ?? 0,
        crossDomain: c.rawSignals?.crossDomain ?? 0,
        customList: c.rawSignals?.customList ?? 0,
        genreMatch: c.rawSignals?.genreMatch ?? 0,
        tagOverlap: c.rawSignals?.tagOverlap ?? 0,
        themeMatch: c.rawSignals?.themeMatch ?? 0,
      },
      finalScore: 0, // not used by gate
    }));
    const survivorExtIds = new Set(
      applyProfileGate(gateInput, opts.userTasteProfile).map(g => g.extId)
    );
    gated = deduped.filter(c => survivorExtIds.has(c.extId));
  }

  // T9: Anti-Spam Filters (director diversity, never-watched genre)
  let antiSpammed = gated;
  if (opts.userTasteProfile) {
    const spamInput: (DiscoverCandidate & AntiSpamCandidate)[] = gated.map(c => ({
      ...c,
      directorId: safeCandPersonsMap.get(c.extId)?.[0] ?? (c.item as Record<string, unknown>).directorId as string | undefined,
      directorName: (c.item as Record<string, unknown>).directorName as string | undefined,
      genres: (Array.isArray(c.item.genre_ids) ? c.item.genre_ids : Array.isArray(c.item.genres) ? c.item.genres : []) as number[],
    }));
    const survivorIds = new Set(
      applyAntiSpamFilters(spamInput, opts.userTasteProfile).map(s => s.extId)
    );
    antiSpammed = gated.filter(c => survivorIds.has(c.extId));
  }

  // 4a. MMR re-rank — sadece "ai" sort modunda uygula; diğer sort'lar kullanıcı tercihini korur.
  // Embedding'i null olan candidate'lar MMR dışına alınır ve sona eklenir.
  let mmrDeduped = antiSpammed;
  if (!opts.filters?.sort || opts.filters.sort === "ai") {
    const withVec: MmrCandidate<DiscoverCandidate>[] = [];
    const withoutVec: DiscoverCandidate[] = [];
    for (const c of antiSpammed) {
      const vec = safeEmbeddingMap.get(c.extId);
      if (vec && vec.length > 0) {
        withVec.push({ item: c, relevance: c.scoreBreakdown ? c.scoreBreakdown.embedding : 0, vector: vec });
      } else {
        withoutVec.push(c);
      }
    }
    if (withVec.length > 0) {
      const reranked = mmrRerank(withVec, Math.min(withVec.length, finalSize + (opts.explorationCount ?? 2)), 0.7);
      mmrDeduped = [...reranked, ...withoutVec];
    }
  }

  // T11: Profile-Aware Gemini Cognitive Reranker (ratings >= 10)
  if (opts.userTasteProfile && opts.userTasteProfile.totalRated >= 10 && !opts.filters?.sort) {
    try {
      // 2026-05: Top-25 → Top-50 (Gemini'nin daha geniş aday havuzunda derin değerlendirme yapması için)
      const candidatesToRerank = mmrDeduped.slice(0, 50).map((c, i) => {
        const itemData = c.item as Record<string, unknown>;
        const rawCandGenres = (Array.isArray(itemData.genre_ids) ? itemData.genre_ids : Array.isArray(itemData.genres) ? itemData.genres : []) as number[];
        const genreNames = rawCandGenres.map(gid => TMDB_GENRE_NAMES[gid]).filter(Boolean);

        return {
          extId: c.extId,
          title: (itemData.title ?? itemData.name ?? "") as string,
          year: parseItemYear(itemData) ? String(parseItemYear(itemData)) : "",
          overview: (itemData.overview ?? "") as string,
          algorithmicRank: i + 1,
          topSignals: c.scoreBreakdown ? [
            { signal: "embedding", score: c.scoreBreakdown.embedding },
            { signal: "person", score: c.scoreBreakdown.person },
            { signal: "cf", score: c.scoreBreakdown.cf },
            { signal: "crossDomain", score: c.scoreBreakdown.crossDomain }
          ].filter(s => s.score > 0) : [],
          genres: genreNames,
          imdbRating: (itemData.imdbRating ?? itemData.vote_average) as number | undefined,
          directorName: itemData.directorName as string | undefined,
          themes: itemData.themes as string[] | undefined,
          atmosphere: itemData.atmosphere as string[] | undefined,
          cinematography: itemData.cinematography as string[] | undefined,
        };
      });

      console.log(`[discoverPipeline:RERANK] Triggering Gemini Reranker for user ${opts.userId} with ${candidatesToRerank.length} candidates`);
      const rerankResult = await geminiRerank(candidatesToRerank, opts.userTasteProfile, finalSize, selectedThemes);

      if (rerankResult.source === "gemini-rerank") {
        const newResult: DiscoverCandidate[] = [];
        for (const item of rerankResult.reranked) {
          const original = mmrDeduped.find(c => c.extId === item.extId);
          if (original) {
            const updatedItem = {
              ...original,
              item: {
                ...original.item,
                reason: item.reason, // Gemini'nin yazdığı Türkçe gerekçe
              }
            };
            newResult.push(updatedItem);
          }
        }
        // Geri kalanları fallback olarak altına ekle
        const includedIds = new Set(newResult.map(n => n.extId));
        for (const c of mmrDeduped) {
          if (!includedIds.has(c.extId)) {
            newResult.push(c);
          }
        }
        mmrDeduped = newResult;
        console.log(`[discoverPipeline:RERANK] Gemini Reranker finished successfully with ${newResult.length} total items`);
      }
    } catch (err) {
      console.warn("[discoverPipeline:RERANK] Gemini Reranker failed, falling back gracefully:", err);
    }
  }

  if (mmrDeduped.length <= finalSize) {
    // Wave 17: shown_recommendations'a yaz (fire-and-forget)
    insertShownRecommendations(mmrDeduped, opts.userId, opts.scope);
    return mmrDeduped;
  }

  // 4. Bandit exploration — son N slot için source rotation
  const topN = mmrDeduped.slice(0, finalSize);
  let finalResult = topN;
  if (explorationCount > 0 && mmrDeduped.length > finalSize) {
    const rest = mmrDeduped.slice(finalSize);
    const bandit = opts.banditStore ?? DEFAULT_BANDIT;
    const exploration = pickExplorationItems(
      rest,
      (c) => c.source,
      bandit,
      explorationCount,
    );
    // En düşük skorlu N item'ı exploration ile değiştir
    if (exploration.length > 0) {
      const filteredTop = topN.slice(0, finalSize - exploration.length);
      // Top'ta zaten varsa filtrele
      const explorationFresh = exploration.filter((e) => !filteredTop.some((t) => t.extId === e.extId));
      finalResult = [...filteredTop, ...explorationFresh].slice(0, finalSize);
    }
  }

  // Wave 17: shown_recommendations'a yaz (fire-and-forget)
  insertShownRecommendations(finalResult, opts.userId, opts.scope);

  return finalResult;
}

/**
 * Wave 17: Final sonuçları shown_recommendations tablosuna fire-and-forget olarak yazar.
 * Response latency'sini bloklamaz.
 */
function insertShownRecommendations(
  items: DiscoverCandidate[],
  userId: string,
  scope: string,
): void {
  if (items.length === 0) return;
  const sb = getSupabaseAdmin();
  if (!sb) return;

  void Promise.resolve(
    sb.from("shown_recommendations").insert(
      items.map((item) => ({
        user_id: userId,
        scope,
        ext_id: String(item.extId),
        source: item.source ?? null,
      }))
    )
  ).then((result) => {
    const { error } = result as { error: { message: string } | null };
    if (error) {
      console.warn("[discover] shown_recommendations insert failed", error.message);
    }
  }).catch((err: unknown) => {
    console.warn("[discover] shown_recommendations insert exception", err);
  });
}

/**
 * Helper: bir item'ın source'unu RecSource enum'una map'le (telemetri için).
 */
export function candidateSourceToRecSource(
  source: DiscoverCandidate["source"],
): "ai" | "cf" | "external" | "cross_domain" | "bandit" | "person" | "cold_start" {
  // 'bandit' source'unu kullanmıyoruz; exploration zaten orijinal source'unu korur
  return source;
}

// ── W19 yardımcı fonksiyonlar ────────────────────────────────────────────────

/**
 * DiscoverCandidate'in item objesinden yayın yılını çıkarır.
 * releaseDate, release_date, year, first_air_date alanlarını sırayla dener.
 */
function parseItemYear(item: Record<string, unknown>): number | null {
  const candidates = [
    item["releaseDate"],
    item["release_date"],
    item["first_air_date"],
    item["year"],
  ];
  for (const v of candidates) {
    if (typeof v === "number" && v > 1800) return v;
    if (typeof v === "string" && v.length >= 4) {
      const n = Number(v.slice(0, 4));
      if (n > 1800) return n;
    }
  }
  return null;
}

// ── FAZ 2-A2 yardımcı fonksiyonlar ──────────────────────────────────────────

/**
 * Verilen scope için cross-domain arama yapılacak hedef scope listesini döner.
 * movie → ["series", "book"], series → ["movie", "book"], diğerleri → [].
 */
function buildCrossDomainScopes(scope: EmbeddingScope): MediaScope[] {
  switch (scope) {
    case "movie":
      return ["series", "book"];
    case "series":
      return ["movie", "book"];
    default:
      return [];
  }
}

/**
 * Kullanıcının affinity listesini extId → normalleştirilmiş skor (0-1) Map'ine çevirir.
 * Maksimum affinity skoru 1.0'a normalleştirilir.
 */
function buildDirectorAffinityMap(
  topPersons: Array<{ extId: string; affinityScore: number; interactionCount: number }>,
): Map<string, number> {
  const map = new Map<string, number>();
  if (topPersons.length === 0) return map;

  const maxScore = Math.max(...topPersons.map((p) => p.affinityScore), 1);
  for (const p of topPersons) {
    map.set(p.extId, Math.min(1, p.affinityScore / maxScore));
  }
  return map;
}

/**
 * W20-fix: Batch olarak aday filmlerin yönetmen + oyuncu listesini çeker.
 * Döndürülen Map: tmdb_id (string) → string[] (director + cast person IDs).
 * Her candidate için max 6 person ID (1 director + 5 cast).
 */
async function fetchCandidatePersons(
  scope: "movie" | "series",
  extIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (extIds.length === 0) return map;

  if (scope === "movie") {
    const { getMovieCredits } = await import("@/lib/external/tmdb");
    // W20-fix: 50 → 100 — tüm adayları kontrol et (cache hit'lerde maliyet sıfır)
    const slice = extIds.slice(0, 100);
    const results: PromiseSettledResult<{ extId: string; personIds: string[] } | null>[] = [];
    const chunkSize = 10;
    for (let i = 0; i < slice.length; i += chunkSize) {
      const chunk = slice.slice(i, i + chunkSize);
      const chunkResults = await Promise.allSettled(
        chunk.map(async (extId) => {
          const idNum = Number(extId);
          if (!Number.isFinite(idNum)) return null;
          const credits = await getMovieCredits(idNum);
          const personIds: string[] = [];
          if (credits.director?.id) personIds.push(String(credits.director.id));
          for (const c of credits.cast ?? []) {
            if (c.id) personIds.push(String(c.id));
          }
          return personIds.length > 0 ? { extId, personIds } : null;
        }),
      );
      results.push(...chunkResults);
      // CRITICAL FIX: Sleep between chunks to prevent TMDB 429 rate limits
      // and prevent the Circuit Breaker from tripping and blocking all subsequent requests.
      if (i + chunkSize < slice.length) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    for (const r of results) {
      if (r.status === "fulfilled" && r.value) {
        map.set(r.value.extId, r.value.personIds);
      }
    }
    return map;
  }

  if (scope === "series") {
    const sb = getSupabaseAdmin();
    if (sb) {
      try {
        const { data, error } = await sb
          .from("series")
          .select("tmdb_id, creator_id, metadata")
          .in("tmdb_id", extIds);
        if (!error && data) {
          for (const row of data) {
            const tmdbId = String(row.tmdb_id ?? "");
            if (!tmdbId) continue;
            const colVal = (row as Record<string, unknown>)["creator_id"];
            if (typeof colVal === "string" && colVal.trim()) {
              map.set(tmdbId, [colVal.trim()]);
              continue;
            }
            const meta = (row as Record<string, unknown>).metadata;
            if (meta && typeof meta === "object") {
              const metaObj = meta as Record<string, unknown>;
              const metaVal = metaObj["creator_id"] ?? metaObj["director_id"];
              if (typeof metaVal === "string" && metaVal.trim()) {
                map.set(tmdbId, [metaVal.trim()]);
              }
            }
          }
        }
      } catch {
        // sessiz
      }
    }

    // Dynamic TMDB fetch for candidates not present in local Supabase DB
    const missingExtIds = extIds.filter((id) => !map.has(id));
    if (missingExtIds.length > 0) {
      const { getSeriesCreators } = await import("@/lib/external/tmdb");
      const slice = missingExtIds.slice(0, 100);
      const results: PromiseSettledResult<{ extId: string; personIds: string[] } | null>[] = [];
      const chunkSize = 10;
      for (let i = 0; i < slice.length; i += chunkSize) {
        const chunk = slice.slice(i, i + chunkSize);
        const chunkResults = await Promise.allSettled(
          chunk.map(async (extId) => {
            const idNum = Number(extId);
            if (!Number.isFinite(idNum)) return null;
            const creatorIds = await getSeriesCreators(idNum);
            return creatorIds.length > 0 ? { extId, personIds: creatorIds } : null;
          }),
        );
        results.push(...chunkResults);
        // Sleep between chunks to prevent TMDB 429 rate limits
        if (i + chunkSize < slice.length) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      for (const r of results) {
        if (r.status === "fulfilled" && r.value) {
          map.set(r.value.extId, r.value.personIds);
        }
      }
    }

    return map;
  }

  return map;
}

/**
 * Bir adayın personSignatureSim skorunu hesaplar.
 * - candidateDirectorMap: extId → director extId
 * - directorAffinityMap: director extId → normalleştirilmiş affinity (0-1)
 *
 * Eşleşme bulunursa affinity skoru döner, yoksa 0.
 */
function computePersonSim(
  candidateExtId: string,
  candidatePersonsMap: Map<string, string[]>,
  personAffinityMap: Map<string, number>,
): number {
  if (personAffinityMap.size === 0) return 0;
  const personIds = candidatePersonsMap.get(candidateExtId);
  if (!personIds || personIds.length === 0) return 0;
  // Tüm eşleşen person'lar arasında max affinity al
  let maxAffinity = 0;
  for (const pid of personIds) {
    const aff = personAffinityMap.get(pid);
    if (aff && aff > maxAffinity) maxAffinity = aff;
  }
  return maxAffinity;
}

/**
 * Cross-domain komşuluk haritasını oluşturur: candidateExtId → similarity (0-1).
 *
 * Süreç:
 * 1. Her hedef scope için userCentroidUniversal çek
 * 2. Centroid varsa findCrossDomainNeighbors ile top-50 komşu çek
 * 3. Aday extId'leri komşu listesiyle kesiştirir, max similarity alır
 *
 * Başarısız scope'lar atlanır — asla throw etmez.
 */
async function buildCrossDomainNeighborMap(
  userId: string,
  currentScope: MediaScope,
  targetScopes: MediaScope[],
  candidateExtIds: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (candidateExtIds.length === 0 || targetScopes.length === 0) return map;

  const candidateSet = new Set(candidateExtIds);

  // Her hedef scope için paralel çalış
  const results = await Promise.allSettled(
    targetScopes.map(async (targetScope): Promise<CrossDomainNeighbor[]> => {
      // W13.1: userCentroidUniversalCached — 7 günlük LRU cache, DB'ye gitmez
      // "movie"→"movies", "series"→"series", "book" desteklenmiyor (cross-domain scope)
      const cacheScope = targetScope === "movie" ? "movies" : targetScope === "series" ? "series" : null;
      const centroid = cacheScope
        ? await userCentroidUniversalCached(userId, cacheScope).catch(() => null)
        : null;
      if (!centroid) return [];

      // Bu centroid'e göre mevcut scope'ta top-50 komşu bul
      const neighbors = await findCrossDomainNeighbors(centroid, currentScope, 50).catch(() => []);
      return neighbors;
    }),
  );

  // Tüm scope sonuçlarını birleştir; aday extId için max similarity al
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const neighbor of result.value) {
      if (!candidateSet.has(neighbor.extId)) continue;
      const existing = map.get(neighbor.extId) ?? 0;
      // cosine similarity -1..1 → 0..1 normalize
      const sim = Math.max(0, Math.min(1, (neighbor.similarity + 1) / 2));
      if (sim > existing) {
        map.set(neighbor.extId, sim);
      }
    }
  }

  return map;
}
