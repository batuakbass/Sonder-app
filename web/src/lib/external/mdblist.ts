// MDBList API wrapper — küratör/topluluk listeleri + agregat puanlar.
// MDBList, Trakt/IMDb/Letterboxd/RT listelerini parse edip verir → "insan seçkisi"
// listeleri yasal şekilde içe aktarmanın köprüsü. Auth: ?apikey= query param.
// Tüm fonksiyonlar hata durumunda güvenli varsayılan döner, throw etmez.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE_URL = "https://api.mdblist.com";
const SOURCE = "mdblist";

function apiKey(): string {
  return process.env.MDBLIST_API_KEY ?? "";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// ── Tipler ─────────────────────────────────────────────────────────────────────

export interface MdbListInfo {
  id: number;
  name: string;
  slug?: string;
  /** "movie" | "show" */
  mediatype?: string;
  items?: number;
  likes?: number;
  user?: string;
  description?: string;
}

export interface MdbListItem {
  tmdbId?: number;
  imdbId?: string;
  title: string;
  year?: number;
  /** "movie" | "show" */
  mediatype: "movie" | "show";
  rank?: number;
  /** append_to_response=poster ile gelen tam TMDB poster URL'i. */
  posterUrl?: string;
}

// ── Parsing ────────────────────────────────────────────────────────────────────

function parseListInfo(raw: unknown): MdbListInfo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "number" ? raw.id : Number(raw.id);
  const name = typeof raw.name === "string" ? raw.name : (typeof raw.title === "string" ? raw.title : "");
  if (!Number.isFinite(id) || !name) return null;
  return {
    id,
    name,
    slug: typeof raw.slug === "string" ? raw.slug : undefined,
    mediatype: typeof raw.mediatype === "string" ? raw.mediatype : undefined,
    items: typeof raw.items === "number" ? raw.items : undefined,
    likes: typeof raw.likes === "number" ? raw.likes : undefined,
    user: typeof raw.user_name === "string" ? raw.user_name : (typeof raw.username === "string" ? raw.username : undefined),
    description: typeof raw.description === "string" ? raw.description : undefined,
  };
}

function parseListItem(raw: unknown): MdbListItem | null {
  if (!isRecord(raw)) return null;
  const title = typeof raw.title === "string" ? raw.title : "";
  if (!title) return null;

  // tmdb id farklı alan adlarında gelebilir
  const tmdbRaw = raw.tmdbid ?? raw.tmdb_id ?? raw.tmdb ?? (isRecord(raw.ids) ? raw.ids.tmdb : undefined);
  const tmdbId = typeof tmdbRaw === "number" ? tmdbRaw : (typeof tmdbRaw === "string" && tmdbRaw ? Number(tmdbRaw) : undefined);

  const imdbRaw = raw.imdb_id ?? raw.imdbid ?? (isRecord(raw.ids) ? raw.ids.imdb : undefined);
  const imdbId = typeof imdbRaw === "string" ? imdbRaw : undefined;

  const mt = typeof raw.mediatype === "string" ? raw.mediatype : "movie";
  const mediatype: "movie" | "show" = mt === "show" || mt === "tv" || mt === "series" ? "show" : "movie";

  const yearRaw = raw.release_year ?? raw.year;
  const year = typeof yearRaw === "number" ? yearRaw : (typeof yearRaw === "string" && yearRaw ? Number(yearRaw) : undefined);

  const posterUrl = typeof raw.poster === "string" ? raw.poster : undefined;

  return {
    tmdbId: Number.isFinite(tmdbId as number) ? (tmdbId as number) : undefined,
    imdbId,
    title,
    year: Number.isFinite(year as number) ? (year as number) : undefined,
    mediatype,
    rank: typeof raw.rank === "number" ? raw.rank : undefined,
    posterUrl,
  };
}

async function mdbFetch(path: string): Promise<unknown> {
  const ok = await acquireSlot(SOURCE, 3000);
  if (!ok) return null;
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE_URL}${path}${sep}apikey=${encodeURIComponent(apiKey())}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) throw new Error(`MDBList HTTP ${res.status}`);
    return null;
  }
  return res.json();
}

// ── Dışa açık fonksiyonlar ──────────────────────────────────────────────────────

/** Popüler/öne çıkan topluluk listeleri. */
export async function getMdbTopLists(limit = 40): Promise<MdbListInfo[]> {
  if (!apiKey()) return [];
  return cacheOrFetch(
    { source: SOURCE, key: `top-lists:${limit}`, ttlSeconds: 12 * 3600 },
    () =>
      withCircuitBreaker(
        SOURCE,
        async () => {
          const data = await mdbFetch(`/lists/top`);
          if (!Array.isArray(data)) return [];
          return data.map(parseListInfo).filter((x): x is MdbListInfo => x !== null).slice(0, limit);
        },
        [] as MdbListInfo[],
      ),
  );
}

/** Bir listenin (id) öğeleri. Yanıt dizi ya da {movies,shows} olabilir — ikisini de destekler. */
export async function getMdbListItems(listId: number, limit = 60): Promise<MdbListItem[]> {
  if (!apiKey()) return [];
  return cacheOrFetch(
    { source: SOURCE, key: `list-items:${listId}:${limit}`, ttlSeconds: 12 * 3600 },
    () =>
      withCircuitBreaker(
        SOURCE,
        async () => {
          const data = await mdbFetch(`/lists/${listId}/items?limit=${limit}&append_to_response=poster`);
          let rows: unknown[] = [];
          if (Array.isArray(data)) {
            rows = data;
          } else if (isRecord(data)) {
            const movies = Array.isArray(data.movies) ? data.movies : [];
            const shows = Array.isArray(data.shows) ? data.shows : [];
            rows = [...movies, ...shows];
          }
          return rows.map(parseListItem).filter((x): x is MdbListItem => x !== null).slice(0, limit);
        },
        [] as MdbListItem[],
      ),
  );
}

// ── Media info + çoklu-platform puanlar ────────────────────────────────────────

export interface MdbRating {
  /** ham kaynak adı: imdb, tomatoes, popcorn, metacritic, letterboxd, trakt, tmdb, rogerebert, myanimelist */
  source: string;
  /** kaynağın kendi ölçeğindeki değeri (IMDb 8.8, Letterboxd 4.2, RT 87...) */
  value: number | null;
  /** 0-100 normalize skor */
  score: number | null;
  votes: number | null;
}

export interface MdbMediaInfo {
  title: string;
  year: number | null;
  /** 0-100 MDBList birleşik skor */
  score: number | null;
  scoreAverage: number | null;
  ratings: MdbRating[];
  /** yayın platformu adları (varsa) */
  streams: string[];
  certification: string | null;
}

function parseRating(raw: unknown): MdbRating | null {
  if (!isRecord(raw) || typeof raw.source !== "string") return null;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { source: raw.source, value: num(raw.value), score: num(raw.score), votes: num(raw.votes) };
}

/**
 * Bir eserin çoklu-platform puanlarını + temel bilgisini döner.
 * provider: "tmdb" | "imdb"; type: "movie" | "show".
 */
export async function getMdbMediaInfo(
  provider: "tmdb" | "imdb",
  type: "movie" | "show",
  id: string | number,
): Promise<MdbMediaInfo | null> {
  if (!apiKey()) return null;
  return cacheOrFetch(
    { source: SOURCE, key: `media:${provider}:${type}:${id}`, ttlSeconds: 24 * 3600 },
    () =>
      withCircuitBreaker(
        SOURCE,
        async () => {
          const data = await mdbFetch(`/${provider}/${type}/${id}`);
          if (!isRecord(data)) return null;
          const ratingsRaw = Array.isArray(data.ratings) ? data.ratings : [];
          const streamsRaw = Array.isArray(data.streams) ? data.streams : [];
          const streams = streamsRaw
            .map((s) => (isRecord(s) && typeof s.name === "string" ? s.name : null))
            .filter((x): x is string => x !== null);
          return {
            title: typeof data.title === "string" ? data.title : "",
            year: typeof data.year === "number" ? data.year : null,
            score: typeof data.score === "number" ? data.score : null,
            scoreAverage: typeof data.score_average === "number" ? data.score_average : null,
            ratings: ratingsRaw.map(parseRating).filter((x): x is MdbRating => x !== null),
            streams,
            certification: typeof data.certification === "string" ? data.certification : null,
          } satisfies MdbMediaInfo;
        },
        null as MdbMediaInfo | null,
      ),
  );
}

/** Liste ara (başlık/anahtar kelimeye göre). */
export async function searchMdbLists(query: string, limit = 20): Promise<MdbListInfo[]> {
  if (!apiKey() || !query.trim()) return [];
  return cacheOrFetch(
    { source: SOURCE, key: `search-lists:${query.toLowerCase()}:${limit}`, ttlSeconds: 6 * 3600 },
    () =>
      withCircuitBreaker(
        SOURCE,
        async () => {
          const data = await mdbFetch(`/lists/search?query=${encodeURIComponent(query)}`);
          const arr = Array.isArray(data) ? data : (isRecord(data) && Array.isArray(data.results) ? data.results : []);
          return arr.map(parseListInfo).filter((x): x is MdbListInfo => x !== null).slice(0, limit);
        },
        [] as MdbListInfo[],
      ),
  );
}
