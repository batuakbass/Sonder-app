// Trakt API wrapper — trend ve ilgili film/dizi keşfi.
// Auth: trakt-api-key header, rate limit: 1000 istek/5 dakika.
// Tüm fonksiyonlar hata durumunda güvenli varsayılan döner, hiçbiri throw yapmaz.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";

const BASE_URL = "https://api.trakt.tv";
const SOURCE = "trakt";

// --- Tip tanımları ---

export interface TraktMovie {
  traktId: number;
  tmdbId?: number;
  title: string;
  year?: number;
  watchers: number;
}

export interface TraktShow {
  traktId: number;
  tmdbId?: number;
  title: string;
  year?: number;
  watchers: number;
}

// --- İç yardımcı fonksiyonlar ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function buildHeaders(): Record<string, string> {
  const clientId = process.env.TRAKT_CLIENT_ID;
  if (!clientId) return {};
  return {
    "trakt-api-key": clientId,
    "trakt-api-version": "2",
    "Content-Type": "application/json",
  };
}

function parseTraktMovieItem(item: Record<string, unknown>, watchers: number): TraktMovie | null {
  const movie = item["movie"];
  if (!isRecord(movie)) return null;

  const ids = movie["ids"];
  const traktId = isRecord(ids) && typeof ids["trakt"] === "number" ? ids["trakt"] : undefined;
  const tmdbId = isRecord(ids) && typeof ids["tmdb"] === "number" ? ids["tmdb"] : undefined;
  const title = typeof movie["title"] === "string" ? movie["title"] : undefined;
  const year = typeof movie["year"] === "number" ? movie["year"] : undefined;

  if (!traktId || !title) return null;

  return { traktId, tmdbId, title, year, watchers };
}

function parseTraktShowItem(item: Record<string, unknown>, watchers: number): TraktShow | null {
  const show = item["show"];
  if (!isRecord(show)) return null;

  const ids = show["ids"];
  const traktId = isRecord(ids) && typeof ids["trakt"] === "number" ? ids["trakt"] : undefined;
  const tmdbId = isRecord(ids) && typeof ids["tmdb"] === "number" ? ids["tmdb"] : undefined;
  const title = typeof show["title"] === "string" ? show["title"] : undefined;
  const year = typeof show["year"] === "number" ? show["year"] : undefined;

  if (!traktId || !title) return null;

  return { traktId, tmdbId, title, year, watchers };
}

function parseTraktRelatedMovie(item: unknown): TraktMovie | null {
  if (!isRecord(item)) return null;

  const ids = item["ids"];
  const traktId = isRecord(ids) && typeof ids["trakt"] === "number" ? ids["trakt"] : undefined;
  const tmdbId = isRecord(ids) && typeof ids["tmdb"] === "number" ? ids["tmdb"] : undefined;
  const title = typeof item["title"] === "string" ? item["title"] : undefined;
  const year = typeof item["year"] === "number" ? item["year"] : undefined;

  if (!traktId || !title) return null;

  return { traktId, tmdbId, title, year, watchers: 0 };
}

function parseTraktRelatedShow(item: unknown): TraktShow | null {
  if (!isRecord(item)) return null;

  const ids = item["ids"];
  const traktId = isRecord(ids) && typeof ids["trakt"] === "number" ? ids["trakt"] : undefined;
  const tmdbId = isRecord(ids) && typeof ids["tmdb"] === "number" ? ids["tmdb"] : undefined;
  const title = typeof item["title"] === "string" ? item["title"] : undefined;
  const year = typeof item["year"] === "number" ? item["year"] : undefined;

  if (!traktId || !title) return null;

  return { traktId, tmdbId, title, year, watchers: 0 };
}

// --- Dışa açık fonksiyonlar ---

// GET /movies/trending — Trakt'ta şu an izlenen trend filmler
export async function getTraktTrendingMovies(limit = 10): Promise<TraktMovie[]> {
  if (!process.env.TRAKT_CLIENT_ID) return [];

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 3000);
      if (!ok) return [];

      const url = `${BASE_URL}/movies/trending?limit=${limit}`;
      const res = await fetch(url, {
        headers: buildHeaders(),
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Trakt HTTP ${res.status}`);
        return [];
      }

      const data: unknown = await res.json();
      if (!Array.isArray(data)) return [];

      const result: TraktMovie[] = [];
      for (const item of data) {
        if (!isRecord(item)) continue;
        const watchers = typeof item["watchers"] === "number" ? item["watchers"] : 0;
        const parsed = parseTraktMovieItem(item, watchers);
        if (parsed) result.push(parsed);
      }
      return result;
    },
    [] as TraktMovie[]
  );
}

// GET /shows/trending — Trakt'ta şu an izlenen trend diziler
export async function getTraktTrendingShows(limit = 10): Promise<TraktShow[]> {
  if (!process.env.TRAKT_CLIENT_ID) return [];

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 3000);
      if (!ok) return [];

      const url = `${BASE_URL}/shows/trending?limit=${limit}`;
      const res = await fetch(url, {
        headers: buildHeaders(),
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Trakt HTTP ${res.status}`);
        return [];
      }

      const data: unknown = await res.json();
      if (!Array.isArray(data)) return [];

      const result: TraktShow[] = [];
      for (const item of data) {
        if (!isRecord(item)) continue;
        const watchers = typeof item["watchers"] === "number" ? item["watchers"] : 0;
        const parsed = parseTraktShowItem(item, watchers);
        if (parsed) result.push(parsed);
      }
      return result;
    },
    [] as TraktShow[]
  );
}

// GET /movies/:id/related — Verilen filme benzer filmler
export async function getTraktRelatedMovies(
  traktIdOrSlug: string | number,
  limit = 10
): Promise<TraktMovie[]> {
  if (!process.env.TRAKT_CLIENT_ID) return [];

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 3000);
      if (!ok) return [];

      const url = `${BASE_URL}/movies/${encodeURIComponent(String(traktIdOrSlug))}/related?limit=${limit}`;
      const res = await fetch(url, {
        headers: buildHeaders(),
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Trakt HTTP ${res.status}`);
        return [];
      }

      const data: unknown = await res.json();
      if (!Array.isArray(data)) return [];

      const result: TraktMovie[] = [];
      for (const item of data) {
        const parsed = parseTraktRelatedMovie(item);
        if (parsed) result.push(parsed);
      }
      return result;
    },
    [] as TraktMovie[]
  );
}

// GET /search/tmdb/:tmdbId — TMDB ID'sini Trakt ID'sine çevirir (film veya dizi)
async function resolveTmdbToTraktId(
  tmdbId: number,
  kind: "movie" | "show"
): Promise<number | null> {
  const url = `${BASE_URL}/search/tmdb/${tmdbId}?type=${kind}`;
  try {
    const res = await fetch(url, {
      headers: buildHeaders(),
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 86400 },
    } as RequestInit);
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const first = data[0];
    if (!isRecord(first)) return null;
    const mediaObj = first[kind];
    if (!isRecord(mediaObj)) return null;
    const ids = mediaObj["ids"];
    if (!isRecord(ids)) return null;
    const traktId = ids["trakt"];
    return typeof traktId === "number" ? traktId : null;
  } catch {
    return null;
  }
}

/**
 * TMDB ID üzerinden ilgili film veya dizi önerisi döner.
 * Dahili olarak TMDB→Trakt ID dönüşümü yapar, sonra related endpoint'ini çeker.
 * TRAKT_CLIENT_ID yoksa [] döner.
 */
export async function getTraktRelatedByTmdbId(
  tmdbId: number,
  kind: "movie" | "show",
  limit = 10
): Promise<TraktMovie[] | TraktShow[]> {
  if (!process.env.TRAKT_CLIENT_ID) return [];

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 3000);
      if (!ok) return [];

      // Önce TMDB ID'yi Trakt ID'sine çevir
      const traktId = await resolveTmdbToTraktId(tmdbId, kind);
      if (!traktId) return [];

      if (kind === "movie") {
        return getTraktRelatedMovies(traktId, limit);
      } else {
        return getTraktRelatedShows(traktId, limit);
      }
    },
    [] as TraktMovie[] | TraktShow[]
  );
}

// GET /shows/:id/related — Verilen diziye benzer diziler
export async function getTraktRelatedShows(
  traktIdOrSlug: string | number,
  limit = 10
): Promise<TraktShow[]> {
  if (!process.env.TRAKT_CLIENT_ID) return [];

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 3000);
      if (!ok) return [];

      const url = `${BASE_URL}/shows/${encodeURIComponent(String(traktIdOrSlug))}/related?limit=${limit}`;
      const res = await fetch(url, {
        headers: buildHeaders(),
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Trakt HTTP ${res.status}`);
        return [];
      }

      const data: unknown = await res.json();
      if (!Array.isArray(data)) return [];

      const result: TraktShow[] = [];
      for (const item of data) {
        const parsed = parseTraktRelatedShow(item);
        if (parsed) result.push(parsed);
      }
      return result;
    },
    [] as TraktShow[]
  );
}
