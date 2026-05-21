/**
 * similarItems.ts — "Bu Filme Benzer" algoritması
 *
 * 5 sinyal: embedding (kNN centroid), CF komşuları, tag Jaccard,
 * kişi örtüşmesi, tür Jaccard.
 *
 * Hata toleransı: her adım try/catch ile sarılıdır; eksik veri 0 puan alır.
 */

import { getEmbedding, findSimilar, getEmbeddingsBatch } from "@/lib/cache/embeddings";
import { getItemNeighbors } from "@/lib/recommender/cf";
import { getMovieCredits, getTmdbMovieDetail, getTmdbSeriesDetail } from "@/lib/external/tmdb";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cosineSimilarity, averageVectors } from "@/lib/recommender/cosine";
import { acquireSlot } from "@/lib/external/throttle";

// ─── Public types ─────────────────────────────────────────────────────────────

export interface SimilarItemsInput {
  scope: "movie" | "series";
  tmdbIds: number[];        // 1-5 girdi item
  excludeIds?: Set<number>; // user kütüphanesi (öneri çıkmasın)
  limit?: number;           // default 20
}

export interface SimilarItem {
  tmdbId: number;
  finalScore: number;
  breakdown: {
    embedding: number;
    cf: number;
    tag: number;
    person: number;
    genre: number;
  };
  matchedTags?: string[];
  matchedPersons?: Array<{ id: string; name: string; kind: "director" | "actor" }>;
  reason: string;
}

// ─── Internal types ───────────────────────────────────────────────────────────

interface InputItemData {
  tmdbId: number;
  embedding: number[] | null;
  tags: string[];
  director: { id: string; name: string } | null;
  castIds: Array<{ id: string; name: string }>;
  genreIds: number[];
}

interface CandidateData {
  tmdbId: number;
  embedding: number[] | null;
  tags: string[];
  director: { id: string; name: string } | null;
  castIds: Array<{ id: string; name: string }>;
  genreIds: number[];
  cfScore: number; // max CF score across input items
}

// ─── DB helpers ──────────────────────────────────────────────────────────────

async function fetchItemTags(scope: "movie" | "series", extIds: number[]): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>();
  if (extIds.length === 0) return map;
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return map;
    const { data, error } = await sb
      .from("item_themes")
      .select("ext_id, canonical_tag")
      .eq("scope", scope)
      .in("ext_id", extIds.map(String));
    if (error || !data) return map;
    for (const row of data as { ext_id: string; canonical_tag: string }[]) {
      const id = Number(row.ext_id);
      const arr = map.get(id) ?? [];
      arr.push(row.canonical_tag);
      map.set(id, arr);
    }
  } catch (e) {
    console.warn("[similarItems] fetchItemTags error:", e);
  }
  return map;
}

async function fetchTagBasedCandidates(
  scope: "movie" | "series",
  targetTags: string[],
  excludeIds: Set<number>,
  limit = 80
): Promise<Array<{ tmdbId: number; tagCount: number }>> {
  if (targetTags.length === 0) return [];
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return [];
    const { data, error } = await sb
      .from("item_themes")
      .select("ext_id, canonical_tag")
      .eq("scope", scope)
      .in("canonical_tag", targetTags);
    if (error || !data) return [];

    const counts = new Map<number, number>();
    for (const row of data as { ext_id: string; canonical_tag: string }[]) {
      const id = Number(row.ext_id);
      if (excludeIds.has(id)) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .filter(([, cnt]) => cnt >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([id, cnt]) => ({ tmdbId: id, tagCount: cnt }));
  } catch (e) {
    console.warn("[similarItems] fetchTagBasedCandidates error:", e);
    return [];
  }
}

// ─── TMDB credits fetch helper (wraps getMovieCredits) ───────────────────────

async function fetchCredits(
  scope: "movie" | "series",
  tmdbId: number
): Promise<{ director: { id: string; name: string } | null; cast: Array<{ id: string; name: string }> }> {
  // Only implemented for movies in the existing tmdb helper
  if (scope !== "movie") return { director: null, cast: [] };
  try {
    const credits = await getMovieCredits(tmdbId);
    return {
      director: credits.director ? { id: String(credits.director.id), name: credits.director.name } : null,
      cast: credits.cast.slice(0, 5).map((c) => ({ id: String(c.id), name: c.name })),
    };
  } catch {
    return { director: null, cast: [] };
  }
}

// ─── TMDB detail fetch helper (genres) ───────────────────────────────────────

async function fetchTmdbDetail(
  scope: "movie" | "series",
  tmdbId: number
): Promise<{ genreIds: number[] }> {
  try {
    const data = scope === "movie"
      ? await getTmdbMovieDetail(tmdbId)
      : await getTmdbSeriesDetail(tmdbId);
    if (!data) return { genreIds: [] };
    return { genreIds: (data.genres ?? []).map((g: any) => g.id) };
  } catch {
    return { genreIds: [] };
  }
}

// ─── Score helpers ────────────────────────────────────────────────────────────

function jaccard(a: Set<string> | Set<number>, b: Set<string> | Set<number>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersect = 0;
  for (const x of a as Set<string>) {
    if ((b as Set<string>).has(x)) intersect++;
  }
  const union = a.size + b.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

function jaccardNum(a: Set<number>, b: Set<number>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersect = 0;
  for (const x of a) {
    if (b.has(x)) intersect++;
  }
  const union = a.size + b.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

function personScore(
  targetDirectors: Set<string>,
  targetActors: Set<string>,
  candidateDirector: { id: string; name: string } | null,
  candidateCast: Array<{ id: string; name: string }>
): number {
  // director match → 2 pts, actor match → 1 pt; max = 7 (1 director × 2 + 5 actors × 1)
  let pts = 0;
  if (candidateDirector && targetDirectors.has(candidateDirector.id)) pts += 2;
  for (const actor of candidateCast.slice(0, 5)) {
    if (targetActors.has(actor.id)) pts += 1;
  }
  return Math.min(1, pts / 7);
}

function buildReason(breakdown: SimilarItem["breakdown"], director: string | null, topTags: string[]): string {
  const sorted = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
  const [top1Signal, top1Score] = sorted[0];
  const [top2Signal, top2Score] = sorted[1];

  const high = (v: number) => v > 0.3;

  if (high(breakdown.person) && director) {
    return `${director} ile aynı imza, atmosfer örtüşüyor.`;
  }
  if (high(breakdown.embedding) && high(breakdown.tag) && topTags.length > 0) {
    return `DNA profili ve "${topTags.slice(0, 2).join(", ")}" temaları açısından çok yakın.`;
  }
  if (high(breakdown.cf)) {
    return "Benzer kullanıcılar bu filmi de yüksek puanlamış.";
  }
  if (high(breakdown.genre) && high(breakdown.embedding)) {
    return "Tür ve görsel dil olarak güçlü örtüşme.";
  }
  if (top1Signal === "embedding" || top1Signal === "tag") {
    return `DNA profili ve "${topTags[0] ?? "tema"}" açısından yakın.`;
  }
  return "Çoklu sinyal eşleşmesi (embedding + tema + kişi).";
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function findSimilarItems(input: SimilarItemsInput): Promise<SimilarItem[]> {
  const { scope, tmdbIds, excludeIds = new Set(), limit = 20 } = input;

  // ── ADIM 1: Input filmlerinin verileri (paralel) ──────────────────────────
  const inputDataArr: InputItemData[] = await Promise.all(
    tmdbIds.map(async (tmdbId): Promise<InputItemData> => {
      const [embedding, credits, detail] = await Promise.allSettled([
        getEmbedding(scope, String(tmdbId)),
        fetchCredits(scope, tmdbId),
        fetchTmdbDetail(scope, tmdbId),
      ]);

      return {
        tmdbId,
        embedding: embedding.status === "fulfilled" ? embedding.value : null,
        tags: [], // filled below in batch
        director:
          credits.status === "fulfilled" ? credits.value.director : null,
        castIds:
          credits.status === "fulfilled" ? credits.value.cast : [],
        genreIds:
          detail.status === "fulfilled" ? detail.value.genreIds : [],
      };
    })
  );

  // Batch tag fetch for input items
  const inputTagMap = await fetchItemTags(scope, tmdbIds);
  for (const d of inputDataArr) {
    d.tags = inputTagMap.get(d.tmdbId) ?? [];
  }

  // ── ADIM 2: Hedef agregasyonu ──────────────────────────────────────────────
  const validEmbeddings = inputDataArr.map((d) => d.embedding).filter((e): e is number[] => e !== null);
  const centroid: number[] | null = validEmbeddings.length > 0 ? averageVectors(validEmbeddings) : null;

  const targetTagSet = new Set<string>(inputDataArr.flatMap((d) => d.tags));
  const targetDirectorSet = new Set<string>(
    inputDataArr.map((d) => d.director?.id).filter((id): id is string => !!id)
  );
  const targetActorSet = new Set<string>(
    inputDataArr.flatMap((d) => d.castIds.map((c) => c.id))
  );
  const targetGenreFreq = new Map<number, number>();
  for (const d of inputDataArr) {
    for (const gid of d.genreIds) {
      targetGenreFreq.set(gid, (targetGenreFreq.get(gid) ?? 0) + 1);
    }
  }
  const targetGenreSet = new Set<number>(targetGenreFreq.keys());

  const inputIdSet = new Set<number>(tmdbIds);
  const fullExclude = new Set<number>([...excludeIds, ...inputIdSet]);

  // ── ADIM 3: Aday havuzu ───────────────────────────────────────────────────
  const candidateScoreMap = new Map<number, number>(); // tmdbId → max CF raw

  // (a) Embedding kNN
  if (centroid) {
    try {
      const excludeArr = Array.from(fullExclude).map(String);
      const knnResults = await findSimilar(scope, centroid, { limit: 80, excludeExtIds: excludeArr });
      for (const r of knnResults) {
        const id = Number(r.extId);
        if (!fullExclude.has(id)) candidateScoreMap.set(id, candidateScoreMap.get(id) ?? 0);
      }
    } catch (e) {
      console.warn("[findSimilarItems] embedding kNN error:", e);
    }
  }

  // (b) CF komşuları (paralel per input)
  await Promise.allSettled(
    tmdbIds.map(async (tmdbId) => {
      try {
        const neighbors = await getItemNeighbors(scope, String(tmdbId), 20);
        for (const n of neighbors) {
          const id = Number(n.extId);
          if (fullExclude.has(id)) continue;
          const prev = candidateScoreMap.get(id) ?? 0;
          candidateScoreMap.set(id, Math.max(prev, n.score));
        }
      } catch (e) {
        console.warn("[findSimilarItems] CF neighbors error for", tmdbId, e);
      }
    })
  );

  // (c) Tag-based candidates
  if (targetTagSet.size > 0) {
    try {
      const tagCands = await fetchTagBasedCandidates(scope, Array.from(targetTagSet), fullExclude, 80);
      for (const c of tagCands) {
        if (!candidateScoreMap.has(c.tmdbId)) {
          candidateScoreMap.set(c.tmdbId, 0);
        }
      }
    } catch (e) {
      console.warn("[findSimilarItems] tag candidates error:", e);
    }
  }

  const candidateIds = Array.from(candidateScoreMap.keys()).filter((id) => !fullExclude.has(id));
  console.log(`[findSimilarItems] input=${tmdbIds.length} candidates=${candidateIds.length}, after-scoring top-${limit}`);

  if (candidateIds.length === 0) return [];

  // ── ADIM 4: Candidate verileri (batch) ────────────────────────────────────
  const CHUNK = 5;
  const candidateDataMap = new Map<number, CandidateData>();

  // Initialize with CF scores
  for (const id of candidateIds) {
    candidateDataMap.set(id, {
      tmdbId: id,
      embedding: null,
      tags: [],
      director: null,
      castIds: [],
      genreIds: [],
      cfScore: Math.max(0, Math.min(1, candidateScoreMap.get(id) ?? 0)),
    });
  }

  // Batch fetch tags for all candidates
  const candidateTagMap = await fetchItemTags(scope, candidateIds);
  for (const [id, tags] of candidateTagMap) {
    const cd = candidateDataMap.get(id);
    if (cd) cd.tags = tags;
  }

  // Batch fetch embeddings for all candidates in ONE call
  try {
    const embeddingsMap = await getEmbeddingsBatch(scope, candidateIds.map(String));
    for (const [id, cd] of candidateDataMap) {
      cd.embedding = embeddingsMap.get(String(id)) ?? null;
    }
  } catch (e) {
    console.warn("[findSimilarItems] batch embeddings error:", e);
  }

  // Pre-score to filter top candidates (based on embedding, cf, tag signals which are 75% of total weight)
  const candidatesWithBaseScore = Array.from(candidateDataMap.values()).map((cd) => {
    let embSig = 0;
    if (centroid && cd.embedding) {
      const cos = cosineSimilarity(centroid, cd.embedding);
      embSig = Math.max(0, Math.min(1, (cos + 1) / 2));
    }
    const cfSig = cd.cfScore;
    const tagSig = jaccard(targetTagSet, new Set(cd.tags));
    const baseScore = 0.30 * embSig + 0.25 * cfSig + 0.20 * tagSig;
    return { cd, baseScore };
  });

  // Sort by baseScore descending
  candidatesWithBaseScore.sort((a, b) => b.baseScore - a.baseScore);

  // Take top candidates for full enrichment (genres & credits)
  // Let's enrich top N candidates where N = Math.max(24, limit + 12)
  const enrichmentLimit = Math.max(24, limit + 12);
  const topCandidates = candidatesWithBaseScore.slice(0, enrichmentLimit);

  console.log(`[findSimilarItems] Selected top ${topCandidates.length} candidates for TMDB enrichment out of ${candidateIds.length}`);

  // Fetch credits + detail in parallel for all top candidates (throttling is handled inside TMDB/credits calls via acquireSlot)
  await Promise.allSettled(
    topCandidates.map(async (tc) => {
      const id = tc.cd.tmdbId;
      try {
        const [credits, detail] = await Promise.allSettled([
          fetchCredits(scope, id),
          fetchTmdbDetail(scope, id),
        ]);
        const cd = candidateDataMap.get(id);
        if (!cd) return;
        if (credits.status === "fulfilled") {
          cd.director = credits.value.director;
          cd.castIds = credits.value.cast;
        }
        if (detail.status === "fulfilled") {
          cd.genreIds = detail.value.genreIds;
        }
      } catch (e) {
        console.warn("[findSimilarItems] candidate data enrichment error for", id, e);
      }
    })
  );

  // ── ADIM 5-6: Skorlama + sıralama ─────────────────────────────────────────
  const scored: SimilarItem[] = [];

  for (const tc of topCandidates) {
    const cd = tc.cd;
    try {
      // embedding signal
      let embSig = 0;
      if (centroid && cd.embedding) {
        const cos = cosineSimilarity(centroid, cd.embedding);
        embSig = Math.max(0, Math.min(1, (cos + 1) / 2));
      }

      // CF signal (already 0-1 clamped)
      const cfSig = Math.max(0, Math.min(1, cd.cfScore));

      // Tag Jaccard
      const candidateTagSet = new Set(cd.tags);
      const tagSig = jaccard(targetTagSet, candidateTagSet);

      // Person score
      const personSig = personScore(targetDirectorSet, targetActorSet, cd.director, cd.castIds);

      // Genre Jaccard
      const candidateGenreSet = new Set(cd.genreIds);
      const genreSig = jaccardNum(targetGenreSet, candidateGenreSet);

      const finalScore =
        0.30 * embSig +
        0.25 * cfSig +
        0.20 * tagSig +
        0.15 * personSig +
        0.10 * genreSig;

      const breakdown = {
        embedding: embSig,
        cf: cfSig,
        tag: tagSig,
        person: personSig,
        genre: genreSig,
      };

      // matchedTags (max 3)
      const matchedTags: string[] = [];
      for (const t of candidateTagSet) {
        if (targetTagSet.has(t)) {
          matchedTags.push(t);
          if (matchedTags.length >= 3) break;
        }
      }

      // matchedPersons (max 2)
      const matchedPersons: SimilarItem["matchedPersons"] = [];
      if (cd.director && targetDirectorSet.has(cd.director.id)) {
        matchedPersons.push({ id: cd.director.id, name: cd.director.name, kind: "director" });
      }
      for (const actor of cd.castIds) {
        if (targetActorSet.has(actor.id) && matchedPersons.length < 2) {
          matchedPersons.push({ id: actor.id, name: actor.name, kind: "actor" });
        }
      }

      // Director name for reason (first matched director from input)
      const directorName =
        matchedPersons.find((p) => p.kind === "director")?.name ??
        inputDataArr.find((d) => d.director)?.director?.name ??
        null;

      const reason = buildReason(breakdown, directorName, matchedTags);

      scored.push({
        tmdbId: cd.tmdbId,
        finalScore,
        breakdown,
        matchedTags,
        matchedPersons,
        reason,
      });
    } catch (e) {
      console.warn("[findSimilarItems] scoring error for", cd.tmdbId, e);
    }
  }

  // ── ADIM 7-8: Top N ───────────────────────────────────────────────────────
  scored.sort((a, b) => b.finalScore - a.finalScore);
  return scored.slice(0, limit);
}
