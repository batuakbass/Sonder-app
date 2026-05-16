/**
 * FAZ 5.3-5.5 — Discover endpoint'leri için ortak skorlama + re-rank + bandit pipeline.
 *
 * Mevcut discover endpoint'lerindeki AI + TMDB hibrit aday üretim mantığını
 * BOZMAZ — bu pipeline final aşamada çağrılır:
 *   candidates → applyHybridScoring → bandit exploration → top-N
 *
 * Sinyaller (mevcut altyapıdaki neyi varsa kullanır):
 *   - embedding (varsa user_centroid + item embedding ile cosine)
 *   - person_signature_sim (varsa)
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

  // 1. Centroid + embeddings (best-effort, paralel)
  const candidateExtIds = candidates.map((c) => c.extId);
  const [centroidRecord, embeddingResults, cfScores] = await Promise.all([
    getUserCentroid(opts.userId, opts.scope).catch(() => null),
    Promise.all(
      candidateExtIds.map((extId) => getEmbedding(opts.scope, extId).catch(() => null)),
    ),
    opts.userRatings && opts.userRatings.length > 0
      ? cfScoreBatch(opts.userRatings, opts.scope, candidateExtIds).catch(
          () => new Map<string, number>(),
        )
      : Promise.resolve(new Map<string, number>()),
  ]);

  const centroid = centroidRecord?.embedding ?? undefined;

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

      // person ve cross_domain şimdilik 0 (FAZ 3/4 sinyalleri caller'dan gelmiyor)
      const input: HybridScoreInput = {
        candidateEmbedding,
        userCentroid: centroid,
        cfScore: cf,
        externalScore,
        aiCurationScore: aiCuration,
        novelty,
        personSignatureSim: 0,
        crossDomainSignal: 0,
      };

      return { cand, score: hybridScore(input, weights) };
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
