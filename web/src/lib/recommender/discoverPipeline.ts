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
  WEIGHTS_BY_VARIANT,
  type HybridScoreInput,
  type HybridScoreWeights,
} from "./hybridScorer";
import {
  pickExplorationItems,
  createBanditStore,
  type ArmStats,
} from "./bandit";
import { getUserCentroid, getEmbedding, type EmbeddingScope } from "@/lib/cache/embeddings";
import { cfScoreBatch } from "./cf";
import { getUserTopPersons } from "./personSignature";
import {
  userCentroidUniversal,
  findCrossDomainNeighbors,
  type CrossDomainNeighbor,
  type MediaScope,
} from "./crossDomain";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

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
}

/** Sadece bu modül için process-wide default bandit store. */
const DEFAULT_BANDIT = createBanditStore();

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

  const finalSize = opts.finalSize ?? 15;
  const explorationCount = opts.explorationCount ?? 2;
  const variant = opts.variant ?? "hybrid_full";
  const weights: HybridScoreWeights = WEIGHTS_BY_VARIANT[variant] ?? WEIGHTS_BY_VARIANT.hybrid_full;

  const historySet = new Set(opts.userHistoryExtIds ?? []);

  // 1. Centroid + embeddings + CF + person affinity + cross-domain (hepsi paralel, best-effort)
  const candidateExtIds = candidates.map((c) => c.extId);

  // Cross-domain için film/dizi scopelarında alternatif domainler dene
  const crossDomainScopes = buildCrossDomainScopes(opts.scope);

  const [
    centroidRecord,
    embeddingResults,
    cfScores,
    userTopDirectors,
    candidateDirectorMap,
    crossDomainNeighborMap,
  ] = await Promise.all([
    // Kullanıcı embedding centroid'i
    getUserCentroid(opts.userId, opts.scope).catch(() => null),

    // Aday item embedding'leri (tek tek, parallel)
    Promise.all(
      candidateExtIds.map((extId) => getEmbedding(opts.scope, extId).catch(() => null)),
    ),

    // CF skorları (user rating varsa)
    opts.userRatings && opts.userRatings.length > 0
      ? cfScoreBatch(opts.userRatings, opts.scope, candidateExtIds).catch(
          () => new Map<string, number>(),
        )
      : Promise.resolve(new Map<string, number>()),

    // FAZ 2-A2: Kullanıcının top 5 yönetmen/director affinity listesi
    // Sadece movie/series scope'unda anlam taşır; diğerleri boş döner
    (opts.scope === "movie" || opts.scope === "series")
      ? getUserTopPersons(opts.userId, "director", 5).catch(() => [])
      : Promise.resolve([]),

    // FAZ 2-A2: Batch olarak aday filmlerin/dizilerin yönetmenlerini çek (tek sorgu)
    (opts.scope === "movie" || opts.scope === "series")
      ? fetchCandidateDirectors(opts.scope, candidateExtIds).catch(() => new Map<string, string>())
      : Promise.resolve(new Map<string, string>()),

    // FAZ 2-A2: Cross-domain komşuluk haritası (extId → similarity)
    crossDomainScopes.length > 0
      ? buildCrossDomainNeighborMap(opts.userId, opts.scope as MediaScope, crossDomainScopes, candidateExtIds).catch(() => new Map<string, number>())
      : Promise.resolve(new Map<string, number>()),
  ]);

  const centroid = centroidRecord?.embedding ?? undefined;

  // FAZ 2-A2: Kullanıcının affinity'li yönetmenlerini hızlı arama için Set'e al
  // extId → affinityScore (0-1 normalleştirilmiş)
  const directorAffinityMap = buildDirectorAffinityMap(userTopDirectors);

  // 2. Her aday için skor hesapla
  const aiMax = Math.max(...candidates.map((c) => c.aiRank ?? -1), 0);
  const externalMax = Math.max(...candidates.map((c) => c.externalRank ?? -1), 0);

  const scored: Array<{ cand: DiscoverCandidate; score: number }> = candidates.map(
    (cand, idx) => {
      const candidateEmbedding = embeddingResults[idx] ?? undefined;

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
      const cf = cfScores.get(cand.extId) ?? 0;

      // FAZ 2-A2: person_signature_sim — adayın yönetmeni kullanıcının affinity listesinde mi?
      const personSignatureSim = computePersonSim(cand.extId, candidateDirectorMap, directorAffinityMap);

      // FAZ 2-A2: cross_domain_signal — aday cross-domain komşu listesinde mi?
      const crossDomainSignal = crossDomainNeighborMap.get(cand.extId) ?? 0;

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
      const rawScore = hybridScore(input, weights);

      return { cand, score: rawScore * qualityMultiplier };
    },
  );

  // 3. Skora göre sırala (yüksek → düşük), dedup
  const sorted = scored
    .sort((a, b) => b.score - a.score)
    .map((s) => s.cand);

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
      // Kullanıcının hedef domain'deki centroid'ini al
      const centroid = await userCentroidUniversal(userId, targetScope).catch(() => null);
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
