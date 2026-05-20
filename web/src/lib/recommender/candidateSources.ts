/**
 * 2026-05 — Kullanıcı verisi tabanlı candidate üreticileri.
 *
 * Mevcut discover route'ları AI (Gemini) + TMDB recs/similar + Trakt ile aday
 * üretiyordu. Bu adayların çoğu kullanıcının affinity/rating/embedding
 * profiliyle eşleşmediği için scoreBreakdown'da person/cf/crossDomain hep 0
 * çıkıyordu. Burada **kullanıcının kendi verisinden** doğrudan aday üreten 4
 * kaynak tanımlıyoruz — bu adaylar zaten doğal olarak yüksek skor alır.
 *
 * Hepsi best-effort: hata ⇒ boş dizi.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getPersonMovieCredits } from "@/lib/external/tmdb";
import { getUserTopPersons } from "./personSignature";
import { getUserCentroid, findSimilar } from "@/lib/cache/embeddings";
import { getItemNeighbors } from "./cf";
import type { UserTasteProfile } from "./userTasteProfile";

export interface DerivedCandidate {
  /** TMDB id — int. */
  tmdbId: number;
  /** Türkçe açıklama (UI reason alanına). */
  reason: string;
  /**
   * İç kaynak — discover route bu değeri DiscoverCandidate.source'a çevirir.
   * person | cf | cross_domain | embedding
   */
  origin: "person" | "cf" | "cross_domain" | "embedding";
  /** Opsiyonel meta — bandit/telemetri için. */
  meta?: Record<string, unknown>;
}

// ── PERSON-DRIVEN ───────────────────────────────────────────────────────────

/**
 * Kullanıcının top yönetmen + oyuncu listesinden her birinin filmografisinden
 * en popüler N filmi alır. Excluded ID'leri filtreler.
 *
 * limitPerPerson — her person için en fazla kaç film
 * topDirectors / topActors — kaç kişi taranacak
 * maxTotal — toplam aday üst sınırı (dedup sonrası)
 */
export async function fetchPersonDrivenMovieCandidates(
  userId: string,
  options: {
    excludeIds: Set<number>;
    topDirectors?: number;
    topActors?: number;
    limitPerPerson?: number;
    maxTotal?: number;
  },
): Promise<DerivedCandidate[]> {
  const topDirectorN = options.topDirectors ?? 5;
  const topActorN = options.topActors ?? 5;
  const perPerson = options.limitPerPerson ?? 4;
  const maxTotal = options.maxTotal ?? 15;

  const [directors, actors] = await Promise.all([
    getUserTopPersons(userId, "director", topDirectorN).catch(() => []),
    getUserTopPersons(userId, "actor", topActorN).catch(() => []),
  ]);

  // Her person için filmografi çek (paralel, best-effort)
  const personFetchers = [
    ...directors.map((d) => ({ id: d.extId, kind: "director" as const, name: d.extId })),
    ...actors.map((a) => ({ id: a.extId, kind: "actor" as const, name: a.extId })),
  ];

  const results: PromiseSettledResult<any[]>[] = [];
  const chunkSize = 3; // TMDB'ye aynı anda maksimum 3 sorgu gönder
  for (let i = 0; i < personFetchers.length; i += chunkSize) {
    const chunk = personFetchers.slice(i, i + chunkSize);
    const chunkResults = await Promise.allSettled(
      chunk.map(async (p) => {
        const idNum = Number(p.id);
        if (!Number.isFinite(idNum)) return [];
        const credits = await getPersonMovieCredits(idNum);
        // Filtreleme: oylama sayısı >= 50 ve ortalama puan >= 5.5 olan popüler yapımlar.
        // Sıralama: Popülerliğe göre azalan sırada.
        const filtered = credits
          .filter((c) => (c.voteCount ?? 0) >= 50 && (c.voteAverage ?? 0) >= 5.5)
          .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));

        const creditsToUse = filtered.length > 0 
          ? filtered 
          : credits.slice().sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));

        return creditsToUse.slice(0, perPerson).map((c) => ({
          tmdbId: c.tmdbId,
          kind: p.kind,
          personId: p.id,
        }));
      }),
    );
    results.push(...chunkResults);
  }

  const out: DerivedCandidate[] = [];
  const seen = new Set<number>();
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const entry of r.value) {
      if (!entry.tmdbId || options.excludeIds.has(entry.tmdbId)) continue;
      if (seen.has(entry.tmdbId)) continue;
      seen.add(entry.tmdbId);
      out.push({
        tmdbId: entry.tmdbId,
        origin: "person",
        reason:
          entry.kind === "director"
            ? "Sevdiğin yönetmenin filmografisinden — DNA profiline yüksek uyum."
            : "Sevdiğin oyuncunun filmografisinden — DNA profiline yüksek uyum.",
        meta: { personId: entry.personId, kind: entry.kind },
      });
      if (out.length >= maxTotal) return out;
    }
  }
  return out;
}

// ── CF-DRIVEN (item_neighbors) ──────────────────────────────────────────────

/**
 * Kullanıcının yüksek puan verdiği filmlerin item_neighbors komşularını alır.
 * MovieLens ALS bazlı (var ise) — yoksa embedding fallback'i devreye girer
 * (getItemNeighbors içinde).
 */
export async function fetchCfDrivenMovieCandidates(
  options: {
    userRatings: Array<{ extId: string; rating: number }>;
    excludeIds: Set<number>;
    topRatedToSeed?: number;
    neighborsPerSeed?: number;
    maxTotal?: number;
  },
): Promise<DerivedCandidate[]> {
  const seedCount = options.topRatedToSeed ?? 12;
  const neighborsPerSeed = options.neighborsPerSeed ?? 8;
  const maxTotal = options.maxTotal ?? 15;

  if (options.userRatings.length === 0) return [];

  // En yüksek puanlı seedler (rating ≥ 7 öncelikli)
  const seeds = [...options.userRatings]
    .filter((r) => r.rating >= 7)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, seedCount);

  if (seeds.length === 0) return [];

  const neighborLists = await Promise.allSettled(
    seeds.map((s) => getItemNeighbors("movie", s.extId, neighborsPerSeed)),
  );

  // ext_id → { score: max, seedRating: max, seedExtId: bestSeed }
  const scoreMap = new Map<
    string,
    { score: number; seedRating: number; seedExtId: string }
  >();
  for (let i = 0; i < neighborLists.length; i++) {
    const r = neighborLists[i];
    if (r.status !== "fulfilled") continue;
    const seed = seeds[i];
    for (const n of r.value) {
      const numId = Number(n.extId);
      if (!Number.isFinite(numId)) continue;
      if (options.excludeIds.has(numId)) continue;
      const existing = scoreMap.get(n.extId);
      const combinedScore = n.score * (seed.rating / 10);
      if (!existing || combinedScore > existing.score) {
        scoreMap.set(n.extId, {
          score: combinedScore,
          seedRating: seed.rating,
          seedExtId: seed.extId,
        });
      }
    }
  }

  const ranked = Array.from(scoreMap.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, maxTotal);

  return ranked.map(([extId, info]) => ({
    tmdbId: Number(extId),
    origin: "cf",
    reason: `${info.seedRating}/10 verdiğin filmlerle yapısal olarak benzer (item-item CF).`,
    meta: { seedExtId: info.seedExtId, cfScore: info.score },
  }));
}

// ── EMBEDDING-KNN (user centroid → pgvector kNN) ────────────────────────────

/**
 * Kullanıcının movie centroid'inin pgvector kNN komşuları.
 * Embeddings tablosu zaten kütüphanedeki filmlerden derlendiği için bu
 * adayların çoğu user'ın bilmediği komşu filmler olur.
 */
export async function fetchEmbeddingKnnMovieCandidates(
  options: {
    userId: string;
    excludeIds: Set<number>;
    limit?: number;
  },
): Promise<DerivedCandidate[]> {
  const limit = options.limit ?? 20;

  const centroid = await getUserCentroid(options.userId, "movie").catch(() => null);
  if (!centroid || !centroid.embedding || centroid.embedding.length === 0) return [];

  const excludeStrs = Array.from(options.excludeIds).map(String);
  const similar = await findSimilar("movie", centroid.embedding, {
    limit: limit * 2,
    excludeExtIds: excludeStrs,
  }).catch(() => []);

  const out: DerivedCandidate[] = [];
  const seen = new Set<number>();
  for (const s of similar) {
    const numId = Number(s.extId);
    if (!Number.isFinite(numId) || options.excludeIds.has(numId)) continue;
    if (seen.has(numId)) continue;
    seen.add(numId);
    out.push({
      tmdbId: numId,
      origin: "embedding",
      reason: `DNA profilinle %${Math.round(s.similarity * 100)} embedding benzerliği.`,
      meta: { similarity: s.similarity },
    });
    if (out.length >= limit) break;
  }
  return out;
}

// ── CROSS-DOMAIN (diğer scope centroid → mevcut scope kNN) ──────────────────

/**
 * Movie discover için: user'ın series centroid'i ile pgvector kNN yaparak
 * "dizi zevkine yakın filmleri" bulur.
 */
export async function fetchCrossDomainMovieCandidates(
  options: {
    userId: string;
    excludeIds: Set<number>;
    limit?: number;
  },
): Promise<DerivedCandidate[]> {
  const limit = options.limit ?? 12;

  const seriesCentroid = await getUserCentroid(options.userId, "series").catch(() => null);
  if (
    !seriesCentroid ||
    !seriesCentroid.embedding ||
    seriesCentroid.embedding.length === 0
  ) {
    return [];
  }

  const excludeStrs = Array.from(options.excludeIds).map(String);
  const similar = await findSimilar("movie", seriesCentroid.embedding, {
    limit: limit * 2,
    excludeExtIds: excludeStrs,
  }).catch(() => []);

  const out: DerivedCandidate[] = [];
  const seen = new Set<number>();
  for (const s of similar) {
    const numId = Number(s.extId);
    if (!Number.isFinite(numId) || options.excludeIds.has(numId)) continue;
    if (seen.has(numId)) continue;
    seen.add(numId);
    out.push({
      tmdbId: numId,
      origin: "cross_domain",
      reason: `Sevdiğin dizilere yakın atmosfer/tema — cross-domain DNA eşleşmesi.`,
      meta: { similarity: s.similarity },
    });
    if (out.length >= limit) break;
  }
  return out;
}

// ── SERIES VARYANTLARI ──────────────────────────────────────────────────────

/**
 * Series scope için CF-driven kandidatlar — item_neighbors series scope'unda.
 */
export async function fetchCfDrivenSeriesCandidates(
  options: {
    userRatings: Array<{ extId: string; rating: number }>;
    excludeIds: Set<number>;
    topRatedToSeed?: number;
    neighborsPerSeed?: number;
    maxTotal?: number;
  },
): Promise<DerivedCandidate[]> {
  const seedCount = options.topRatedToSeed ?? 12;
  const neighborsPerSeed = options.neighborsPerSeed ?? 8;
  const maxTotal = options.maxTotal ?? 15;

  if (options.userRatings.length === 0) return [];

  const seeds = [...options.userRatings]
    .filter((r) => r.rating >= 7)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, seedCount);

  if (seeds.length === 0) return [];

  const neighborLists = await Promise.allSettled(
    seeds.map((s) => getItemNeighbors("series", s.extId, neighborsPerSeed)),
  );

  const scoreMap = new Map<
    string,
    { score: number; seedRating: number; seedExtId: string }
  >();
  for (let i = 0; i < neighborLists.length; i++) {
    const r = neighborLists[i];
    if (r.status !== "fulfilled") continue;
    const seed = seeds[i];
    for (const n of r.value) {
      const numId = Number(n.extId);
      if (!Number.isFinite(numId)) continue;
      if (options.excludeIds.has(numId)) continue;
      const existing = scoreMap.get(n.extId);
      const combinedScore = n.score * (seed.rating / 10);
      if (!existing || combinedScore > existing.score) {
        scoreMap.set(n.extId, {
          score: combinedScore,
          seedRating: seed.rating,
          seedExtId: seed.extId,
        });
      }
    }
  }

  const ranked = Array.from(scoreMap.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, maxTotal);

  return ranked.map(([extId, info]) => ({
    tmdbId: Number(extId),
    origin: "cf",
    reason: `${info.seedRating}/10 verdiğin dizilerle yapısal olarak benzer.`,
    meta: { seedExtId: info.seedExtId, cfScore: info.score },
  }));
}

export async function fetchEmbeddingKnnSeriesCandidates(
  options: {
    userId: string;
    excludeIds: Set<number>;
    limit?: number;
  },
): Promise<DerivedCandidate[]> {
  const limit = options.limit ?? 20;

  const centroid = await getUserCentroid(options.userId, "series").catch(() => null);
  if (!centroid || !centroid.embedding || centroid.embedding.length === 0) return [];

  const excludeStrs = Array.from(options.excludeIds).map(String);
  const similar = await findSimilar("series", centroid.embedding, {
    limit: limit * 2,
    excludeExtIds: excludeStrs,
  }).catch(() => []);

  const out: DerivedCandidate[] = [];
  const seen = new Set<number>();
  for (const s of similar) {
    const numId = Number(s.extId);
    if (!Number.isFinite(numId) || options.excludeIds.has(numId)) continue;
    if (seen.has(numId)) continue;
    seen.add(numId);
    out.push({
      tmdbId: numId,
      origin: "embedding",
      reason: `DNA profilinle %${Math.round(s.similarity * 100)} embedding benzerliği.`,
      meta: { similarity: s.similarity },
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchCrossDomainSeriesCandidates(
  options: {
    userId: string;
    excludeIds: Set<number>;
    limit?: number;
  },
): Promise<DerivedCandidate[]> {
  const limit = options.limit ?? 12;

  const movieCentroid = await getUserCentroid(options.userId, "movie").catch(() => null);
  if (!movieCentroid || !movieCentroid.embedding || movieCentroid.embedding.length === 0) {
    return [];
  }

  const excludeStrs = Array.from(options.excludeIds).map(String);
  const similar = await findSimilar("series", movieCentroid.embedding, {
    limit: limit * 2,
    excludeExtIds: excludeStrs,
  }).catch(() => []);

  const out: DerivedCandidate[] = [];
  const seen = new Set<number>();
  for (const s of similar) {
    const numId = Number(s.extId);
    if (!Number.isFinite(numId) || options.excludeIds.has(numId)) continue;
    if (seen.has(numId)) continue;
    seen.add(numId);
    out.push({
      tmdbId: numId,
      origin: "cross_domain",
      reason: `Sevdiğin filmlere yakın atmosfer/tema — cross-domain DNA eşleşmesi.`,
      meta: { similarity: s.similarity },
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Series için person-driven candidate'ları üretmek mevcut TMDB API tasarımıyla
 * zor (getPersonTvCredits yok). Bunu öncelikli yapmadık — series discover person
 * sinyalini sadece scoring aşamasında alır. İleride eklenebilir.
 */
void getSupabaseAdmin;

/**
 * 2026-05: DATABASE-DRIVEN THEMATIC CANDIDATE SOURCE.
 *
 * Kullanıcının zevk profilindeki en sık geçen/beğenilen temaları (themes + atmosphere)
 * doğrudan `dna_profiles` tablosundan GIN-index-supported containment sorguları ile arar.
 * Tamamen lokal/veri-tabanlı ve aşırı hızlı çalışır. Alakasız veya niş olmayan filmleri eler.
 */
export async function fetchDbThematicCandidates(
  options: {
    profile: UserTasteProfile;
    scope: "movie" | "series";
    excludeIds: Set<number>;
    limit?: number;
  }
): Promise<DerivedCandidate[]> {
  const { profile, scope, excludeIds } = options;
  const limit = options.limit ?? 15;

  // 1. Kullanıcının favori tema/atmosfer tag'lerini çıkar
  const userThemes = (profile.dna as any)?.themes ?? [];
  const userAtmosphere = (profile.dna as any)?.atmosphere ?? [];
  
  const frequencyTags = Array.from(profile.userTagFrequency.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => tag);

  const uniqueTags = new Set<string>();
  for (const tag of [...userThemes, ...userAtmosphere, ...frequencyTags]) {
    const normalized = tag.trim().toLowerCase();
    if (normalized && !profile.negativeProfile.hatedTags.has(normalized)) {
      uniqueTags.add(normalized);
    }
  }

  const topTags = Array.from(uniqueTags).slice(0, 8);
  if (topTags.length === 0) return [];

  const supabase = getSupabaseAdmin();
  if (!supabase) return [];

  try {
    // 2. Paralel GIN-index containment sorguları ile adayları topla
    const tagsToQuery = topTags.slice(0, 4); // İlk 4 tag en güçlü tercihleri temsil eder
    const queryPromises = tagsToQuery.flatMap((tag) => [
      supabase
        .from("dna_profiles")
        .select("external_id, dna")
        .eq("media_type", scope)
        .contains("dna", { themes: [tag] })
        .limit(30),
      supabase
        .from("dna_profiles")
        .select("external_id, dna")
        .eq("media_type", scope)
        .contains("dna", { atmosphere: [tag] })
        .limit(30),
    ]);

    const queryResults = await Promise.allSettled(queryPromises);

    // 3. Adayları birleştir ve dedup et
    const candidateMap = new Map<string, any>();
    for (const res of queryResults) {
      if (res.status === "fulfilled" && res.value.data) {
        for (const row of res.value.data) {
          const extId = row.external_id as string;
          if (extId && !excludeIds.has(Number(extId))) {
            candidateMap.set(extId, row.dna);
          }
        }
      }
    }

    if (candidateMap.size === 0) return [];

    // 4. Adayları ağırlıklı tag overlap skoru ile derecelendir
    const scoredCandidates = Array.from(candidateMap.entries()).map(([extId, rawDna]) => {
      const dna = rawDna as { themes?: string[]; atmosphere?: string[]; cinematography?: string[] };
      const candThemes = dna.themes ?? [];
      const candAtmosphere = dna.atmosphere ?? [];
      const candCinematography = dna.cinematography ?? [];
      
      const candTags = new Set(
        [...candThemes, ...candAtmosphere, ...candCinematography].map((t) => t.toLowerCase().trim())
      );

      let overlapCount = 0;
      let weightedScore = 0;
      for (const tag of topTags) {
        if (candTags.has(tag)) {
          overlapCount++;
          const freq = profile.userTagFrequency.get(tag) ?? 1;
          weightedScore += Math.sqrt(freq); // Frekansın karekökü ile ağırlık dengesi
        }
      }

      return {
        tmdbId: Number(extId),
        overlapCount,
        weightedScore,
        themes: candThemes.slice(0, 3).join(", "),
      };
    });

    // 5. Skora göre azalan sırada sırala ve limit kadarını seç
    const sorted = scoredCandidates
      .filter((c) => c.overlapCount > 0)
      .sort((a, b) => b.weightedScore - a.weightedScore || b.overlapCount - a.overlapCount)
      .slice(0, limit);

    return sorted.map((c) => ({
      tmdbId: c.tmdbId,
      origin: "embedding", // scoring loop'un embedding signal'lerinden faydalanması için 'embedding' olarak etiketlenir
      reason: `Profiline tam oturan temalar barındırıyor: ${c.themes}.`,
      meta: { tagOverlapScore: c.weightedScore, overlapTagsCount: c.overlapCount },
    }));
  } catch (err) {
    console.error("[fetchDbThematicCandidates] exception:", err);
    return [];
  }
}

// ── KEYWORD GATE (2026-05) ─────────────────────────────────────────────────

/**
 * Kullanıcının seçtiği kanonik temalara göre `item_themes` tablosundan
 * doğrudan aday üreten sorgu. Samanlıkta iğne aramak yerine, seçilen
 * temaları barındıran filmleri direkt olarak DB'den çeker.
 *
 * OR semantiği: adayın seçilen temalardan EN AZ 1'ini içermesi yeterli.
 * matchCount ≥ 2 olan adaylar daha yüksek sıralanır.
 */
export async function fetchKeywordGateCandidates(options: {
  scope: "movie" | "series";
  selectedThemes: string[];
  excludeIds: Set<number>;
  limit?: number;
}): Promise<DerivedCandidate[]> {
  const { scope, selectedThemes, excludeIds, limit = 30 } = options;

  if (selectedThemes.length === 0) return [];

  try {
    const sb = getSupabaseAdmin();
    if (!sb) return [];

    // item_themes tablosundan seçilen kanonik tag'lere sahip ext_id'leri çek
    const { data: tagRows, error } = await sb
      .from("item_themes")
      .select("ext_id, canonical_tag, weight")
      .eq("scope", scope)
      .in("canonical_tag", selectedThemes);

    if (error || !tagRows || tagRows.length === 0) {
      console.log(`[fetchKeywordGateCandidates] no results for themes=[${selectedThemes.join(",")}] scope=${scope}`);
      return [];
    }

    // ext_id → { matchCount, weightedScore, matchedThemes }
    const extIdMap = new Map<string, { matchCount: number; weightedScore: number; matchedThemes: string[] }>();
    for (const row of tagRows) {
      const extId = String(row.ext_id);
      const tmdbId = Number(extId);
      if (excludeIds.has(tmdbId)) continue;

      const existing = extIdMap.get(extId) ?? { matchCount: 0, weightedScore: 0, matchedThemes: [] };
      existing.matchCount++;
      existing.weightedScore += (row.weight as number) ?? 1;
      existing.matchedThemes.push(row.canonical_tag as string);
      extIdMap.set(extId, existing);
    }

    // Sıralama: çoklu tema eşleşmesi > tekli, ağırlıklı skor > düşük
    const sorted = [...extIdMap.entries()]
      .sort(([, a], [, b]) => b.weightedScore - a.weightedScore || b.matchCount - a.matchCount)
      .slice(0, limit);

    console.log(`[fetchKeywordGateCandidates] scope=${scope} themes=[${selectedThemes.join(",")}] found=${extIdMap.size} returning=${sorted.length}`);

    return sorted.map(([extId, info]) => ({
      tmdbId: Number(extId),
      origin: "embedding" as const, // scoring loop'da doğru sinyal alması için
      reason: `Seçtiğin tema(lar)la doğrudan eşleşiyor: ${info.matchedThemes.join(", ")}.`,
      meta: {
        keywordGateMatchCount: info.matchCount,
        keywordGateWeightedScore: info.weightedScore,
        matchedThemes: info.matchedThemes,
      },
    }));
  } catch (err) {
    console.error("[fetchKeywordGateCandidates] exception:", err);
    return [];
  }
}
