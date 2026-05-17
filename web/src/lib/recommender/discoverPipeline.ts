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
  WEIGHTS_BY_VARIANT,
  type HybridScoreInput,
  type HybridScoreWeights,
} from "./hybridScorer";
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
}

/** Wave 10 — Discover filter/sort seçenekleri. */
export interface DiscoverFilters {
  genres?: string[];
  sort?: "ai" | "imdb" | "year-new" | "year-old" | "random";
  minImdbRating?: number;
  yearRange?: [number, number];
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

  return candidates.filter((c) => {
    const item = c.item as Record<string, unknown>;

    // Genre filter — item.genres yoksa pass
    if (genres && genres.length > 0) {
      const itemGenres = item.genres as string[] | undefined;
      if (itemGenres && itemGenres.length > 0) {
        const hasMatch = genres.some((g) => itemGenres.includes(g));
        if (!hasMatch) return false;
      }
      // itemGenres undefined/empty → pass (graceful)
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

  // Wave 10: genre + imdb + year filtrelerini rank öncesi uygula
  const filtered = applyFilters(candidates, opts.filters);
  const workCandidates = filtered.length > 0 ? filtered : candidates;

  const finalSize = opts.finalSize ?? 15;
  const explorationCount = opts.explorationCount ?? 2;
  const variant = opts.variant ?? "hybrid_full";
  const weights: HybridScoreWeights = WEIGHTS_BY_VARIANT[variant] ?? WEIGHTS_BY_VARIANT.hybrid_full;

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
    candidateDirectorMap,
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
    withTimeout(
      opts.userRatings && opts.userRatings.length > 0
        ? cfScoreBatch(opts.userRatings, opts.scope, candidateExtIds)
        : Promise.resolve(new Map<string, number>()),
      8000,
      new Map<string, number>(),
    ),

    // FAZ 2-A2: Kullanıcının top 5 yönetmen/director affinity listesi
    // W13.1: personSignature LRU wrapper sayesinde cache hit → DB atlıyor
    withTimeout(
      (opts.scope === "movie" || opts.scope === "series")
        ? getUserTopPersons(opts.userId, "director", 5)
        : Promise.resolve([] as Array<{ extId: string; affinityScore: number; interactionCount: number }>),
      8000,
      [] as Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    ),

    // FAZ 2-A2: Batch olarak aday filmlerin/dizilerin yönetmenlerini çek (tek sorgu)
    withTimeout(
      (opts.scope === "movie" || opts.scope === "series")
        ? fetchCandidateDirectors(opts.scope, candidateExtIds)
        : Promise.resolve(new Map<string, string>()),
      8000,
      new Map<string, string>(),
    ),

    // FAZ 2-A2: Cross-domain komşuluk haritası (extId → similarity)
    // W13.1: userCentroidUniversalCached ile centroid cache'li
    withTimeout(
      crossDomainScopes.length > 0
        ? buildCrossDomainNeighborMap(opts.userId, opts.scope as MediaScope, crossDomainScopes, candidateExtIds)
        : Promise.resolve(new Map<string, number>()),
      8000,
      new Map<string, number>(),
    ),
  ]).then((results) =>
    // Promise.allSettled → fulfilled değerleri çıkar, rejected olanlar fallback ile zaten geldi
    results.map((r) => (r.status === "fulfilled" ? r.value : null)),
  ) as [
    { embedding: number[]; sourceCount: number } | null,
    Map<string, number[]>,
    Map<string, number>,
    Array<{ extId: string; affinityScore: number; interactionCount: number }>,
    Map<string, string>,
    Map<string, number>,
  ];

  const centroid = centroidRecord?.embedding ?? undefined;
  // W13.1: batch map null guard — withTimeout fallback new Map() döner
  const safeEmbeddingMap = embeddingBatchMap ?? new Map<string, number[]>();

  // FAZ 2-A2: Kullanıcının affinity'li yönetmenlerini hızlı arama için Set'e al
  // extId → affinityScore (0-1 normalleştirilmiş)
  const directorAffinityMap = buildDirectorAffinityMap(userTopDirectors ?? []);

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
      const personSignatureSim = computePersonSim(cand.extId, candidateDirectorMap ?? new Map(), directorAffinityMap);

      // FAZ 2-A2: cross_domain_signal — aday cross-domain komşu listesinde mi?
      const crossDomainSignal = (crossDomainNeighborMap ?? new Map<string, number>()).get(cand.extId) ?? 0;

      const input: HybridScoreInput = {
        candidateEmbedding,
        userCentroid: centroid,
        cfScore: cf,
        externalScore,
        aiCurationScore: aiCuration,
        novelty,
        personSignatureSim,
        crossDomainSignal,
      };

      // FAZ 6-A: OMDb kalite çarpanı — [0.8x, 1.2x] aralığı.
      // qualityBoost undefined → varsayılan 0.5 → çarpan 1.0 (değişiklik yok).
      const qualityMultiplier = 0.8 + 0.4 * (cand.qualityBoost ?? 0.5);

      // Wave 10: scoreBreakdown — hybridScoreBreakdown ile bileşenleri çıkar
      const breakdown = hybridScoreBreakdown(input, weights);
      const finalScore = breakdown.final * qualityMultiplier;

      // Candidate'e scoreBreakdown ekle (mutasyon — opaque item korunur)
      const candWithBreakdown: DiscoverCandidate = {
        ...cand,
        scoreBreakdown: {
          embedding: breakdown.components.embedding,
          person: breakdown.components.person,
          crossDomain: breakdown.components.crossDomain,
          cf: breakdown.components.cf,
          external: breakdown.components.external,
          ai: breakdown.components.ai,
          novelty: breakdown.components.novelty,
          qualityMultiplier,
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

  if (deduped.length <= finalSize) return deduped;

  // 4. Bandit exploration — son N slot için source rotation
  const topN = deduped.slice(0, finalSize);
  if (explorationCount > 0 && deduped.length > finalSize) {
    const rest = deduped.slice(finalSize);
    const bandit = opts.banditStore ?? DEFAULT_BANDIT;
    const exploration = pickExplorationItems(
      rest,
      (c) => c.source,
      bandit,
      explorationCount,
    );
    // En düşük skorlu N item'ı exploration ile değiştir
    if (exploration.length > 0) {
      const explorationExtIds = new Set(exploration.map((e) => e.extId));
      const filteredTop = topN.slice(0, finalSize - exploration.length);
      // Top'ta zaten varsa filtrele
      const explorationFresh = exploration.filter((e) => !filteredTop.some((t) => t.extId === e.extId));
      return [...filteredTop, ...explorationFresh].slice(0, finalSize);
    }
  }

  return topN;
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
 * Batch: movies veya series tablosundan aday extId'lere ait yönetmen/creator bilgisini çeker.
 * Döndürülen Map: tmdb_id (string) → director ext_id (string).
 *
 * Tablo kolonları:
 *  - movies: tmdb_id, director_id (veya metadata->>'director_id')
 *  - series: tmdb_id, creator_id  (veya metadata->>'creator_id')
 *
 * Kolon yoksa veya sorgu başarısız olursa boş Map döner — asla throw etmez.
 */
async function fetchCandidateDirectors(
  scope: "movie" | "series",
  extIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (extIds.length === 0) return map;

  const sb = getSupabaseAdmin();
  if (!sb) return map;

  try {
    const tableName = scope === "movie" ? "movies" : "series";
    // director_id veya creator_id kolonunu dene; yoksa metadata JSON'dan çek
    const directorCol = scope === "movie" ? "director_id" : "creator_id";

    const { data, error } = await sb
      .from(tableName)
      .select(`tmdb_id, ${directorCol}, metadata`)
      .in("tmdb_id", extIds);

    if (error || !data) return map;

    for (const row of data) {
      const tmdbId = String(row.tmdb_id ?? "");
      if (!tmdbId) continue;

      // Önce ayrı kolonu dene
      const colVal = (row as Record<string, unknown>)[directorCol];
      if (typeof colVal === "string" && colVal.trim()) {
        map.set(tmdbId, colVal.trim());
        continue;
      }

      // Kolon yoksa metadata JSON'da ara
      const meta = (row as Record<string, unknown>).metadata;
      if (meta && typeof meta === "object") {
        const metaObj = meta as Record<string, unknown>;
        const metaVal = metaObj[directorCol] ?? metaObj["director_id"] ?? metaObj["creator_id"];
        if (typeof metaVal === "string" && metaVal.trim()) {
          map.set(tmdbId, metaVal.trim());
        }
      }
    }
  } catch {
    // Sessizce boş map döner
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
  candidateDirectorMap: Map<string, string>,
  directorAffinityMap: Map<string, number>,
): number {
  if (directorAffinityMap.size === 0) return 0;
  const directorExtId = candidateDirectorMap.get(candidateExtId);
  if (!directorExtId) return 0;
  return directorAffinityMap.get(directorExtId) ?? 0;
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
