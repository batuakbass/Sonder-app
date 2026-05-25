// TMDB (The Movie Database) API wrapper — movie and TV series discovery endpoints.
// API key is read from environment variables at call time to support serverless environments.
// All functions cache responses for 24 hours via Next.js fetch revalidation.

import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE_URL = "https://api.themoviedb.org/3";

export interface TmdbItem {
  id: number;
  title: string;           // movie title or series name (normalized from "name" for TV)
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;   // movies
  first_air_date?: string; // series
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  original_language: string;
}

export interface TmdbKeyword {
  id: number;
  name: string;
}

interface TmdbRawItem {
  id: number;
  title?: string;
  name?: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  original_language: string;
}

function normalizeTmdbItem(raw: TmdbRawItem): TmdbItem {
  return {
    ...raw,
    title: raw.title ?? raw.name ?? "",
  };
}

function buildUrl(path: string, apiKey: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams({
    api_key: apiKey,
    language: "en-US",
    ...extra,
  });
  return `${BASE_URL}${path}?${params.toString()}`;
}

async function fetchTmdbPage(url: string): Promise<TmdbRawItem[]> {
  if (isOpen('tmdb')) return [];
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    });

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) {
        recordFailure('tmdb');
      }
      return [];
    }

    const data = (await res.json()) as unknown;

    if (
      typeof data !== "object" ||
      data === null ||
      !("results" in data) ||
      !Array.isArray((data as Record<string, unknown>).results)
    ) {
      recordSuccess('tmdb');
      return [];
    }

    recordSuccess('tmdb');
    return (data as { results: TmdbRawItem[] }).results;
  } catch {
    recordFailure('tmdb');
    return [];
  }
}

// GET /movie/{id}/recommendations — TMDB'nin algoritmik benzer film önerileri
export async function getMovieRecommendations(tmdbId: number, page: number = 1): Promise<TmdbItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `movie-recommendations:${tmdbId}:page=${page}`, ttlSeconds: 12 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/movie/${tmdbId}/recommendations`, apiKey, { page: String(page) });
        const items = await fetchTmdbPage(url);
        return items.map(normalizeTmdbItem);
      } catch {
        return [];
      }
    },
  );
}

// GET /movie/{id}/similar — daha geniş "similar" listesi
export async function getMovieSimilar(tmdbId: number, page: number = 1): Promise<TmdbItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `movie-similar:${tmdbId}:page=${page}`, ttlSeconds: 12 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/movie/${tmdbId}/similar`, apiKey, { page: String(page) });
        const items = await fetchTmdbPage(url);
        return items.map(normalizeTmdbItem);
      } catch {
        return [];
      }
    },
  );
}

// GET /tv/{id}/recommendations — dizi için algoritmik öneriler
export async function getSeriesRecommendations(tmdbId: number, page: number = 1): Promise<TmdbItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `tv-recommendations:${tmdbId}:page=${page}`, ttlSeconds: 12 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/tv/${tmdbId}/recommendations`, apiKey, { page: String(page) });
        const items = await fetchTmdbPage(url);
        return items.map(normalizeTmdbItem);
      } catch {
        return [];
      }
    },
  );
}

// GET /tv/{id}/similar — dizi için geniş "similar" listesi
export async function getSeriesSimilar(tmdbId: number, page: number = 1): Promise<TmdbItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `tv-similar:${tmdbId}:page=${page}`, ttlSeconds: 12 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/tv/${tmdbId}/similar`, apiKey, { page: String(page) });
        const items = await fetchTmdbPage(url);
        return items.map(normalizeTmdbItem);
      } catch {
        return [];
      }
    },
  );
}

// GET /movie/{id}/keywords — human-tagged keywords (atmosphere/themes için bedava sinyal)
export async function getMovieKeywords(tmdbId: number): Promise<TmdbKeyword[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `movie-keywords:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/movie/${tmdbId}/keywords`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("keywords" in data) ||
          !Array.isArray((data as Record<string, unknown>).keywords)
        ) {
          recordSuccess('tmdb');
          return [];
        }

        recordSuccess('tmdb');
        return (data as { keywords: TmdbKeyword[] }).keywords;
      } catch {
        recordFailure('tmdb');
        return [];
      }
    },
  );
}

// GET /tv/{id}/keywords — dizi için human-tagged keywords
export async function getSeriesKeywords(tmdbId: number): Promise<TmdbKeyword[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `tv-keywords:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const url = buildUrl(`/tv/${tmdbId}/keywords`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("results" in data) ||
          !Array.isArray((data as Record<string, unknown>).results)
        ) {
          recordSuccess('tmdb');
          return [];
        }

        recordSuccess('tmdb');
        return (data as { results: TmdbKeyword[] }).results;
      } catch {
        recordFailure('tmdb');
        return [];
      }
    },
  );
}

export interface TmdbCastMember {
  id: number;
  name: string;
}

export interface TmdbMovieCredits {
  director?: { id: number; name: string };
  cast: TmdbCastMember[];
}

export interface TmdbPersonMovieCredit {
  tmdbId: number;
  title: string;
  /** "Director", "Producer" vb. — yoksa cast rolü demektir */
  job?: string;
  popularity?: number;
  voteAverage?: number;
  voteCount?: number;
  releaseDate?: string;
}

interface TmdbCreditsRaw {
  cast?: Array<{ id: number; name: string; order?: number }>;
  crew?: Array<{ id: number; name: string; job: string; department?: string }>;
}

interface TmdbPersonCreditsRaw {
  cast?: Array<{
    id: number;
    title?: string;
    name?: string;
    popularity?: number;
    vote_average?: number;
    vote_count?: number;
    release_date?: string;
  }>;
  crew?: Array<{
    id: number;
    title?: string;
    name?: string;
    job: string;
    popularity?: number;
    vote_average?: number;
    vote_count?: number;
    release_date?: string;
  }>;
}

// GET /movie/{id}/credits → director + top 5 cast (frequency analysis için)
export async function getMovieCredits(tmdbId: number): Promise<TmdbMovieCredits> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return { cast: [] };

  if (isOpen('tmdb')) return { cast: [] };

  return cacheOrFetch(
    { source: "tmdb", key: `movie-credits:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return { cast: [] };

        const url = buildUrl(`/movie/${tmdbId}/credits`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return { cast: [] };
        }

        const data = (await res.json()) as TmdbCreditsRaw;
        const director = (data.crew ?? []).find((c) => c.job === "Director");
        const cast: TmdbCastMember[] = (data.cast ?? [])
          .slice()
          .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
          .slice(0, 5)
          .map((c) => ({ id: c.id, name: c.name }));

        recordSuccess('tmdb');
        return {
          director: director ? { id: director.id, name: director.name } : undefined,
          cast,
        };
      } catch {
        recordFailure('tmdb');
        return { cast: [] };
      }
    },
  );
}

// GET /tv/{id}/credits + /tv/{id}/aggregate_credits → creators/cast for series
// Dizilerde yönetmen yok; "creators" (created_by) + recurring cast'in en üstündekiler kullanılır.
export async function getSeriesCredits(tmdbId: number): Promise<TmdbMovieCredits> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return { cast: [] };

  if (isOpen('tmdb')) return { cast: [] };

  return cacheOrFetch(
    { source: "tmdb", key: `tv-credits:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return { cast: [] };

        // /tv/{id} → created_by listesini almak için
        const detailUrl = buildUrl(`/tv/${tmdbId}`, apiKey);
        const creditsUrl = buildUrl(`/tv/${tmdbId}/credits`, apiKey);

        const [detailRes, creditsRes] = await Promise.all([
          fetch(detailUrl, { signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } }),
          fetch(creditsUrl, { signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } }),
        ]);

        if (!detailRes.ok && !creditsRes.ok) {
          recordFailure('tmdb');
          return { cast: [] };
        }

        let creator: { id: number; name: string } | undefined;
        if (detailRes.ok) {
          const detail = (await detailRes.json()) as {
            created_by?: Array<{ id: number; name: string }>;
          };
          const first = detail.created_by?.[0];
          if (first?.id && first?.name) creator = { id: first.id, name: first.name };
        }

        let cast: TmdbCastMember[] = [];
        if (creditsRes.ok) {
          const data = (await creditsRes.json()) as TmdbCreditsRaw;
          cast = (data.cast ?? [])
            .slice()
            .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
            .slice(0, 5)
            .map((c) => ({ id: c.id, name: c.name }));
        }

        recordSuccess('tmdb');
        return { director: creator, cast };
      } catch {
        recordFailure('tmdb');
        return { cast: [] };
      }
    },
  );
}

// GET /person/{id}/movie_credits → bir kişinin (yönetmen/oyuncu) tüm filmleri
export async function getPersonMovieCredits(personId: number): Promise<TmdbPersonMovieCredit[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `person-movie-credits:${personId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];

        const url = buildUrl(`/person/${personId}/movie_credits`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return [];
        }

        const data = (await res.json()) as TmdbPersonCreditsRaw;
        const seen = new Set<number>();
        const result: TmdbPersonMovieCredit[] = [];

        for (const crewItem of data.crew ?? []) {
          if (!crewItem.id || seen.has(crewItem.id)) continue;
          seen.add(crewItem.id);
          result.push({
            tmdbId: crewItem.id,
            title: crewItem.title ?? crewItem.name ?? "",
            job: crewItem.job,
            popularity: crewItem.popularity,
            voteAverage: crewItem.vote_average,
            voteCount: crewItem.vote_count,
            releaseDate: crewItem.release_date,
          });
        }
        for (const castItem of data.cast ?? []) {
          if (!castItem.id || seen.has(castItem.id)) continue;
          seen.add(castItem.id);
          result.push({
            tmdbId: castItem.id,
            title: castItem.title ?? castItem.name ?? "",
            popularity: castItem.popularity,
            voteAverage: castItem.vote_average,
            voteCount: castItem.vote_count,
            releaseDate: castItem.release_date,
          });
        }

        recordSuccess('tmdb');
        return result;
      } catch {
        recordFailure('tmdb');
        return [];
      }
    },
  );
}

// GET /person/{id} — profile_path (avatar) ve name alanlarını döner, 7 gün cache.
// 2026-05: Detail variant (name + avatar) — eski getTmdbPersonAvatar wrapper olarak korunur.
export interface TmdbPersonDetail {
  name: string | null;
  avatar: string | null;
}

export async function getTmdbPersonDetail(
  personId: number | string
): Promise<TmdbPersonDetail> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return { name: null, avatar: null };

  if (isOpen("tmdb")) return { name: null, avatar: null };

  return cacheOrFetch<TmdbPersonDetail>(
    { source: "tmdb", key: `person-detail:${personId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return { name: null, avatar: null };

        const url = buildUrl(`/person/${personId}`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 604800 }, // 7 gün
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure("tmdb");
          }
          return { name: null, avatar: null };
        }

        const data = (await res.json()) as { name?: string | null; profile_path?: string | null };
        recordSuccess("tmdb");

        return {
          name: data?.name ?? null,
          avatar: data?.profile_path ? `https://image.tmdb.org/t/p/w185${data.profile_path}` : null,
        };
      } catch {
        recordFailure("tmdb");
        return { name: null, avatar: null };
      }
    },
  );
}

// Backward-compat wrapper — sadece avatar döner.
export async function getTmdbPersonAvatar(
  personId: number | string
): Promise<string | null> {
  const detail = await getTmdbPersonDetail(personId);
  return detail.avatar;
}

// GET /discover/movie or /discover/tv — keyword-driven candidate pool
export interface TmdbDiscoverItem {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  vote_count: number;
  popularity: number;
  genre_ids: number[];
  poster_path: string | null;
  overview: string;
}

export async function getTmdbDiscover(params: {
  withKeywords?: string;
  withGenres?: string;
  withoutGenres?: string;
  withoutKeywords?: string;
  /** T4: Virgülle ayrılmış TMDB person ID'leri — yönetmen/oyuncu filmografisi filtresi */
  withPeople?: string;
  voteCountGte?: number;
  voteAverageGte?: number;
  primaryReleaseDateGte?: string;
  primaryReleaseDateLte?: string;
  withOriginalLanguage?: string;
  sortBy?: "popularity.desc" | "vote_average.desc" | "primary_release_date.desc" | "primary_release_date.asc";
  page?: number;
  scope?: "movie" | "tv";
}): Promise<TmdbDiscoverItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen("tmdb")) return [];

  const scope = params.scope ?? "movie";

  // Deterministic cache key: param pairs sorted alphabetically + scope prefix
  const keyParts: [string, string][] = [
    ["scope", scope],
    ...(params.withKeywords ? [["with_keywords", params.withKeywords] as [string, string]] : []),
    ...(params.withGenres ? [["with_genres", params.withGenres] as [string, string]] : []),
    ...(params.withoutGenres ? [["without_genres", params.withoutGenres] as [string, string]] : []),
    ...(params.withoutKeywords ? [["without_keywords", params.withoutKeywords] as [string, string]] : []),
    ...(params.withPeople ? [["with_people", params.withPeople] as [string, string]] : []),
    ...(params.voteCountGte !== undefined ? [["vote_count.gte", String(params.voteCountGte)] as [string, string]] : []),
    ...(params.voteAverageGte !== undefined ? [["vote_average.gte", String(params.voteAverageGte)] as [string, string]] : []),
    ...(params.primaryReleaseDateGte ? [["primary_release_date.gte", params.primaryReleaseDateGte] as [string, string]] : []),
    ...(params.primaryReleaseDateLte ? [["primary_release_date.lte", params.primaryReleaseDateLte] as [string, string]] : []),
    ...(params.withOriginalLanguage ? [["with_original_language", params.withOriginalLanguage] as [string, string]] : []),
    ...(params.sortBy ? [["sort_by", params.sortBy] as [string, string]] : []),
    ...(params.page !== undefined ? [["page", String(params.page)] as [string, string]] : []),
  ];
  keyParts.sort((a, b) => a[0].localeCompare(b[0]));
  const cacheKey = `discover:${keyParts.map(([k, v]) => `${k}=${v}`).join("&")}`;

  return cacheOrFetch(
    { source: "tmdb", key: cacheKey, ttlSeconds: 12 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];

        const extra: Record<string, string> = {
          include_adult: "false",
          language: "en-US",
        };
        if (params.withKeywords) extra["with_keywords"] = params.withKeywords;
        if (params.withGenres) extra["with_genres"] = params.withGenres;
        if (params.withoutGenres) extra["without_genres"] = params.withoutGenres;
        if (params.withoutKeywords) extra["without_keywords"] = params.withoutKeywords;
        if (params.withPeople) extra["with_people"] = params.withPeople;
        if (params.voteCountGte !== undefined) extra["vote_count.gte"] = String(params.voteCountGte);
        if (params.voteAverageGte !== undefined) extra["vote_average.gte"] = String(params.voteAverageGte);
        if (params.primaryReleaseDateGte) extra["primary_release_date.gte"] = params.primaryReleaseDateGte;
        if (params.primaryReleaseDateLte) extra["primary_release_date.lte"] = params.primaryReleaseDateLte;
        if (params.withOriginalLanguage) extra["with_original_language"] = params.withOriginalLanguage;
        if (params.sortBy) extra["sort_by"] = params.sortBy;
        if (params.page !== undefined) extra["page"] = String(params.page);

        const url = buildUrl(`/discover/${scope}`, apiKey, extra);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 43200 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) recordFailure("tmdb");
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("results" in data) ||
          !Array.isArray((data as Record<string, unknown>).results)
        ) {
          recordSuccess("tmdb");
          return [];
        }

        recordSuccess("tmdb");
        return (data as { results: TmdbDiscoverItem[] }).results;
      } catch {
        recordFailure("tmdb");
        return [];
      }
    }
  );
}

// GET /movie/{id}/watch/providers or /tv/{id}/watch/providers
export interface TmdbWatchProviders {
  flatrate?: Array<{ provider_id: number; provider_name: string; logo_path: string }>;
  rent?: Array<{ provider_id: number; provider_name: string; logo_path: string }>;
  buy?: Array<{ provider_id: number; provider_name: string; logo_path: string }>;
}

export async function getTmdbWatchProviders(
  tmdbId: number,
  scope: "movie" | "tv",
  region: string = "TR"
): Promise<TmdbWatchProviders | null> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return null;

  if (isOpen("tmdb")) return null;

  return cacheOrFetch(
    { source: "tmdb", key: `watch-providers:${scope}:${tmdbId}:${region}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return null;

        const url = buildUrl(`/${scope}/${tmdbId}/watch/providers`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) recordFailure("tmdb");
          return null;
        }

        const data = (await res.json()) as unknown;
        recordSuccess("tmdb");

        if (
          typeof data !== "object" ||
          data === null ||
          !("results" in data) ||
          typeof (data as Record<string, unknown>).results !== "object"
        ) {
          return null;
        }

        const results = (data as { results: Record<string, TmdbWatchProviders> }).results;
        return results[region] ?? null;
      } catch {
        recordFailure("tmdb");
        return null;
      }
    }
  );
}

export async function getTmdbWatchProvidersBatch(
  items: Array<{ tmdbId: number; scope: "movie" | "tv" }>,
  region: string = "TR"
): Promise<Map<number, TmdbWatchProviders | null>> {
  const map = new Map<number, TmdbWatchProviders | null>();
  if (items.length === 0) return map;

  const CONCURRENCY = 8;
  const chunks: typeof items[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    chunks.push(items.slice(i, i + CONCURRENCY));
  }

  for (const chunk of chunks) {
    const results = await Promise.allSettled(
      chunk.map((item) => getTmdbWatchProviders(item.tmdbId, item.scope, region))
    );
    for (let i = 0; i < chunk.length; i++) {
      const r = results[i];
      map.set(chunk[i].tmdbId, r.status === "fulfilled" ? r.value : null);
    }
  }

  return map;
}

// GET /search/movie or /search/tv
export async function searchTmdb(
  kind: "movie" | "tv",
  query: string,
  year?: number
): Promise<TmdbItem[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  const yearPart = year !== undefined ? `:year=${year}` : "";
  return cacheOrFetch(
    { source: "tmdb", key: `search-${kind}:${encodeURIComponent(query)}${yearPart}`, ttlSeconds: 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];
        const extra: Record<string, string> = { query };
        if (year !== undefined) {
          extra[kind === "movie" ? "year" : "first_air_date_year"] = String(year);
        }

        const url = buildUrl(`/search/${kind}`, apiKey, extra);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("results" in data) ||
          !Array.isArray((data as Record<string, unknown>).results)
        ) {
          recordSuccess('tmdb');
          return [];
        }

        recordSuccess('tmdb');
        return (data as { results: TmdbRawItem[] }).results.map(normalizeTmdbItem);
      } catch {
        recordFailure('tmdb');
        return [];
      }
    },
  );
}

// GET /search/multi — single-call movie + tv + person search
export type TmdbMultiResult =
  | { kind: "movie"; tmdbId: number; title: string; year: number | null; posterPath: string | null; popularity: number }
  | { kind: "series"; tmdbId: number; title: string; year: number | null; posterPath: string | null; popularity: number }
  | { kind: "person"; tmdbId: number; name: string; dept: string | null; profilePath: string | null; popularity: number; knownFor: string[] };

interface TmdbMultiRaw {
  id: number;
  media_type: string;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  profile_path?: string | null;
  popularity?: number;
  known_for_department?: string | null;
  known_for?: Array<{ title?: string; name?: string }>;
}

export async function searchTmdbMulti(query: string, limit?: number): Promise<TmdbMultiResult[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen("tmdb")) return [];

  const cap = Math.min(limit ?? 20, 30);

  return cacheOrFetch(
    { source: "tmdb", key: `search-multi:${encodeURIComponent(query)}:${cap}`, ttlSeconds: 300 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];

        const params = new URLSearchParams({
          api_key: apiKey,
          query,
          include_adult: "false",
          language: "tr-TR",
          page: "1",
        });
        const url = `${BASE_URL}/search/multi?${params.toString()}`;
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 300 },
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) recordFailure("tmdb");
          return [];
        }

        const data = (await res.json()) as unknown;

        if (
          typeof data !== "object" ||
          data === null ||
          !("results" in data) ||
          !Array.isArray((data as Record<string, unknown>).results)
        ) {
          recordSuccess("tmdb");
          return [];
        }

        const raw = (data as { results: TmdbMultiRaw[] }).results;
        const mapped: TmdbMultiResult[] = [];

        for (const item of raw) {
          const pop = item.popularity ?? 0;
          if (item.media_type === "movie") {
            const yearRaw = item.release_date?.slice(0, 4);
            mapped.push({
              kind: "movie",
              tmdbId: item.id,
              title: item.title ?? item.name ?? "",
              year: yearRaw ? parseInt(yearRaw, 10) : null,
              posterPath: item.poster_path ?? null,
              popularity: pop,
            });
          } else if (item.media_type === "tv") {
            const yearRaw = item.first_air_date?.slice(0, 4);
            mapped.push({
              kind: "series",
              tmdbId: item.id,
              title: item.name ?? item.title ?? "",
              year: yearRaw ? parseInt(yearRaw, 10) : null,
              posterPath: item.poster_path ?? null,
              popularity: pop,
            });
          } else if (item.media_type === "person") {
            const knownFor = (item.known_for ?? [])
              .slice(0, 3)
              .map((k) => k.title ?? k.name ?? "")
              .filter(Boolean);
            mapped.push({
              kind: "person",
              tmdbId: item.id,
              name: item.name ?? "",
              dept: item.known_for_department ?? null,
              profilePath: item.profile_path ?? null,
              popularity: pop,
              knownFor,
            });
          }
        }

        recordSuccess("tmdb");
        return mapped
          .sort((a, b) => b.popularity - a.popularity)
          .slice(0, cap);
      } catch {
        recordFailure("tmdb");
        return [];
      }
    },
  );
}

// GET /tv/{id} → extracts created_by.id strings (7-day cache)
export async function getSeriesCreators(tmdbId: number): Promise<string[]> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return [];

  if (isOpen('tmdb')) return [];

  return cacheOrFetch(
    { source: "tmdb", key: `series-creators:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return [];

        const url = buildUrl(`/tv/${tmdbId}`, apiKey);
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return [];
        }

        const data = (await res.json()) as { created_by?: Array<{ id: number }> };
        recordSuccess('tmdb');
        return (data.created_by ?? []).map((c) => String(c.id));
      } catch {
        recordFailure('tmdb');
        return [];
      }
    },
  );
}

// GET /movie/{id} — 7-day cache
export async function getTmdbMovieDetail(tmdbId: number): Promise<any> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return null;

  if (isOpen('tmdb')) return null;

  return cacheOrFetch(
    { source: "tmdb", key: `movie-detail:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return null;
        const url = buildUrl(`/movie/${tmdbId}`, apiKey, { language: "tr-TR" });
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return null;
        }
        const data = await res.json();
        recordSuccess('tmdb');
        return data;
      } catch {
        recordFailure('tmdb');
        return null;
      }
    },
  );
}

// GET /tv/{id} — 7-day cache
export async function getTmdbSeriesDetail(tmdbId: number): Promise<any> {
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return null;

  if (isOpen('tmdb')) return null;

  return cacheOrFetch(
    { source: "tmdb", key: `tv-detail:${tmdbId}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("tmdb", 3000);
        if (!ok) return null;
        const url = buildUrl(`/tv/${tmdbId}`, apiKey, { language: "tr-TR" });
        const res = await fetch(url, {
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        });
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('tmdb');
          }
          return null;
        }
        const data = await res.json();
        recordSuccess('tmdb');
        return data;
      } catch {
        recordFailure('tmdb');
        return null;
      }
    },
  );
}

