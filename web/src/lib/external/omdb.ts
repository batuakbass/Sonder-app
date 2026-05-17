// OMDb (Open Movie Database) API wrapper — IMDb puanı, Metascore, tomato meter vb.
// Auth: apikey sorgu parametresi. Ücretsiz katman: 1000 istek/gün.
// Tüm fonksiyonlar hata durumunda null döner, hiçbiri throw yapmaz.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE_URL = "https://www.omdbapi.com/";
const SOURCE = "omdb";

// --- Tip tanımları ---

export interface OmdbDetails {
  imdbId: string;
  title: string;
  year: string;
  type: string;             // "movie" | "series" | "episode"
  rated: string;            // yaş sınıflaması (PG-13 vb.)
  runtime: string;
  genre: string;
  director: string;
  writer: string;
  actors: string;
  plot: string;
  language: string;
  country: string;
  awards: string;
  posterUrl: string;
  imdbRating: number | null;  // 0-10 arası sayı, "N/A" ise null
  imdbVotes: string;
  metascore: number | null;   // 0-100 arası sayı, "N/A" ise null
  tomatoMeter: string;        // Rotten Tomatoes puanı (ham string, "N/A" olabilir)
  boxOffice: string;
  totalSeasons?: string;      // sadece diziler için
}

// --- İç yardımcı fonksiyonlar ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

// "8.5" veya "N/A" gibi string'leri güvenli şekilde sayıya çevirir
function parseRating(value: unknown): number | null {
  if (typeof value !== "string" || value === "N/A" || value.trim() === "") return null;
  const num = parseFloat(value.replace(",", ""));
  return isNaN(num) ? null : num;
}

function parseOmdbResponse(data: unknown): OmdbDetails | null {
  if (!isRecord(data)) return null;

  // OMDb başarısız yanıtlarda Response: "False" döner
  if (data["Response"] === "False") return null;

  const imdbId = str(data["imdbID"]);
  if (!imdbId) return null;

  return {
    imdbId,
    title: str(data["Title"]),
    year: str(data["Year"]),
    type: str(data["Type"]),
    rated: str(data["Rated"]),
    runtime: str(data["Runtime"]),
    genre: str(data["Genre"]),
    director: str(data["Director"]),
    writer: str(data["Writer"]),
    actors: str(data["Actors"]),
    plot: str(data["Plot"]),
    language: str(data["Language"]),
    country: str(data["Country"]),
    awards: str(data["Awards"]),
    posterUrl: str(data["Poster"]),
    imdbRating: parseRating(data["imdbRating"]),
    imdbVotes: str(data["imdbVotes"]),
    metascore: parseRating(data["Metascore"]),
    tomatoMeter: str(data["tomatoMeter"]),
    boxOffice: str(data["BoxOffice"]),
    totalSeasons: typeof data["totalSeasons"] === "string" ? data["totalSeasons"] : undefined,
  };
}

// --- Dışa açık fonksiyonlar ---

// IMDb ID ile film/dizi detaylarını çeker (birincil yol)
export async function getOmdbByImdbId(imdbId: string): Promise<OmdbDetails | null> {
  const apiKey = process.env.OMDB_API_KEY;
  if (!apiKey) return null;

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 2000);
      if (!ok) return null;

      const params = new URLSearchParams({
        apikey: apiKey,
        i: imdbId,
        plot: "short",
      });
      const url = `${BASE_URL}?${params.toString()}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`OMDb HTTP ${res.status}`);
        return null;
      }

      const data: unknown = await res.json();
      return parseOmdbResponse(data);
    },
    null as OmdbDetails | null
  );
}

// Başlık (ve opsiyonel yıl) ile arama — IMDb ID bilinmediğinde fallback

/** İç implementasyon — doğrudan OMDb API'sine gider (cacheOrFetch tarafından çağrılır). */
async function _getOmdbBySearchImpl(title: string, year?: number): Promise<OmdbDetails | null> {
  const apiKey = process.env.OMDB_API_KEY;
  if (!apiKey) return null;

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 2000);
      if (!ok) return null;

      const paramObj: Record<string, string> = {
        apikey: apiKey,
        t: title,
        plot: "short",
      };
      if (year !== undefined) paramObj["y"] = String(year);

      const params = new URLSearchParams(paramObj);
      const url = `${BASE_URL}?${params.toString()}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`OMDb HTTP ${res.status}`);
        return null;
      }

      const data: unknown = await res.json();
      return parseOmdbResponse(data);
    },
    null as OmdbDetails | null,
  );
}

/**
 * Başlık (ve opsiyonel yıl) ile arama — IMDb ID bilinmediğinde fallback.
 *
 * W13.1: cacheOrFetch ile sarmalandı (30 gün TTL, in-memory + Supabase 2-katman cache).
 * Invalidation: TTL bazlı; manuel invalidation gereksiz (OMDb verileri nadiren değişir).
 */
export async function getOmdbBySearch(title: string, year?: number): Promise<OmdbDetails | null> {
  return cacheOrFetch(
    { source: "omdb", key: `search:${title}:${year ?? ""}`, ttlSeconds: 2_592_000 }, // 30 gün
    () => _getOmdbBySearchImpl(title, year),
  );
}
