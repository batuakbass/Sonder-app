// Discogs API wrapper — veritabanı arama, yayın detayı ve sanatçı diskografisi.
// Kimlik doğrulama: DISCOGS_TOKEN env değişkeni varsa authenticated istekler yapılır
// (anonim: dakikada 60 istek); token varsa dakikada 240 isteğe çıkar.
// User-Agent başlığı zorunludur; aksi takdirde API 403 döner.
// Tüm fonksiyonlar hata durumunda güvenli varsayılan döner, asla fırlatmaz.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE = "https://api.discogs.com";

// Discogs, kimliği belirtmeyen istekleri reddeder.
const USER_AGENT = "Kozmos/1.0 +https://kozmos.app";

// --- iç yardımcılar ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}

function strArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const result = v.filter((item): item is string => typeof item === "string");
  return result.length > 0 ? result : undefined;
}

// Discogs token varsa authenticated başlık oluşturur, yoksa anonim istek gönderir.
function discogsHeaders(): HeadersInit {
  const token = process.env.DISCOGS_TOKEN;
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "application/vnd.discogs.v2.discogs+json",
  };
  if (token) {
    headers["Authorization"] = `Discogs token=${token}`;
  }
  return headers;
}

// --- dışa açık fonksiyonlar ---

/**
 * Discogs veritabanında yayın, sanatçı veya master arar.
 * Endpoint: GET /database/search?q={query}&type={type}
 * Dönen sonuç sayısı `limit` ile kısıtlanır (API tarafında per_page ile de gönderilir).
 */
export async function searchDiscogs(
  query: string,
  type: "release" | "artist" | "master",
  limit = 5,
): Promise<
  Array<{
    id: number;
    title: string;
    type: string;
    year?: number;
    genre?: string[];
    style?: string[];
  }>
> {
  if (!query) return [];

  return cacheOrFetch(
    { source: "discogs", key: `search-${type}:${encodeURIComponent(query)}:limit=${limit}`, ttlSeconds: 7 * 24 * 3600 },
    () => withCircuitBreaker(
      "discogs",
      async () => {
        const ok = await acquireSlot("discogs", 3000);
        if (!ok) return [];

        const params = new URLSearchParams({
          q: query,
          type,
          per_page: String(Math.min(limit, 100)),
        });

        const res = await fetch(
          `${BASE}/database/search?${params.toString()}`,
          {
            headers: discogsHeaders(),
            signal: AbortSignal.timeout(8000),
            next: { revalidate: 86400 },
          } as RequestInit,
        );

        if (!res.ok) return [];

        const data: unknown = await res.json();

        // Yanıt yapısı: { results: [{ id, title, type, year, genre, style }] }
        if (!isRecord(data)) return [];

        const results = data["results"];
        if (!Array.isArray(results)) return [];

        const output: Array<{
          id: number;
          title: string;
          type: string;
          year?: number;
          genre?: string[];
          style?: string[];
        }> = [];

        for (const item of results) {
          if (!isRecord(item)) continue;

          const id = num(item["id"]);
          if (id === undefined) continue;

          const title = str(item["title"]) ?? "";
          const itemType = str(item["type"]) ?? type;

          // year API'den string veya number olarak gelebilir.
          const yearRaw = item["year"];
          let year: number | undefined;
          if (typeof yearRaw === "number") {
            year = yearRaw;
          } else if (typeof yearRaw === "string" && yearRaw.length > 0) {
            const parsed = parseInt(yearRaw, 10);
            if (!isNaN(parsed)) year = parsed;
          }

          output.push({
            id,
            title,
            type: itemType,
            year,
            genre: strArray(item["genre"]),
            style: strArray(item["style"]),
          });

          if (output.length >= limit) break;
        }

        return output;
      },
      [],
    ),
  );
}

/**
 * Belirli bir Discogs yayın kaydının tüm detaylarını döner.
 * Endpoint: GET /releases/{releaseId}
 * Bulunamazsa veya hata olursa null döner.
 */
export async function getDiscogsRelease(releaseId: number): Promise<{
  id: number;
  title: string;
  year?: number;
  genres: string[];
  styles: string[];
  tracklist: Array<{ position: string; title: string; duration?: string }>;
} | null> {
  if (!releaseId) return null;

  return cacheOrFetch(
    { source: "discogs", key: `release:${releaseId}`, ttlSeconds: 7 * 24 * 3600 },
    () => withCircuitBreaker(
      "discogs",
      async () => {
        const ok = await acquireSlot("discogs", 3000);
        if (!ok) return null;

        const res = await fetch(
          `${BASE}/releases/${encodeURIComponent(releaseId)}`,
          {
            headers: discogsHeaders(),
            signal: AbortSignal.timeout(8000),
            next: { revalidate: 86400 },
          } as RequestInit,
        );

        if (!res.ok) return null;

        const data: unknown = await res.json();
        if (!isRecord(data)) return null;

        const id = num(data["id"]) ?? releaseId;
        const title = str(data["title"]) ?? "";

        // year bazen eksik olabilir.
        const yearRaw = data["year"];
        let year: number | undefined;
        if (typeof yearRaw === "number") {
          year = yearRaw;
        } else if (typeof yearRaw === "string" && yearRaw.length > 0) {
          const parsed = parseInt(yearRaw, 10);
          if (!isNaN(parsed)) year = parsed;
        }

        const genres = strArray(data["genres"]) ?? [];
        const styles = strArray(data["styles"]) ?? [];

        // Parça listesi: [{ position, title, duration }]
        const tracklistRaw = data["tracklist"];
        const tracklist: Array<{ position: string; title: string; duration?: string }> = [];

        if (Array.isArray(tracklistRaw)) {
          for (const track of tracklistRaw) {
            if (!isRecord(track)) continue;
            tracklist.push({
              position: str(track["position"]) ?? "",
              title: str(track["title"]) ?? "",
              duration: str(track["duration"]),
            });
          }
        }

        return { id, title, year, genres, styles, tracklist };
      },
      null,
    ),
  );
}

/**
 * Bir sanatçının Discogs'taki yayın listesini döner.
 * Endpoint: GET /artists/{artistId}/releases?per_page={limit}
 * Dönen kayıtlar yayın ID'si, başlık, yıl ve sanatçıdaki rolü içerir.
 */
export async function getDiscogsArtistReleases(
  artistId: number,
  limit = 20,
): Promise<Array<{ id: number; title: string; year?: number; role: string }>> {
  if (!artistId) return [];

  return cacheOrFetch(
    { source: "discogs", key: `artist-releases:${artistId}:limit=${limit}`, ttlSeconds: 7 * 24 * 3600 },
    () => withCircuitBreaker(
      "discogs",
      async () => {
        const ok = await acquireSlot("discogs", 3000);
        if (!ok) return [];

        const params = new URLSearchParams({
          per_page: String(Math.min(limit, 100)),
        });

        const res = await fetch(
          `${BASE}/artists/${encodeURIComponent(artistId)}/releases?${params.toString()}`,
          {
            headers: discogsHeaders(),
            signal: AbortSignal.timeout(8000),
            next: { revalidate: 86400 },
          } as RequestInit,
        );

        if (!res.ok) return [];

        const data: unknown = await res.json();

        // Yanıt yapısı: { releases: [{ id, title, year, role, type, ... }] }
        if (!isRecord(data)) return [];

        const releases = data["releases"];
        if (!Array.isArray(releases)) return [];

        const result: Array<{ id: number; title: string; year?: number; role: string }> = [];

        for (const item of releases) {
          if (!isRecord(item)) continue;

          const id = num(item["id"]);
          if (id === undefined) continue;

          const title = str(item["title"]) ?? "";
          const role = str(item["role"]) ?? "";

          // year yine string veya number gelebilir.
          const yearRaw = item["year"];
          let year: number | undefined;
          if (typeof yearRaw === "number") {
            year = yearRaw;
          } else if (typeof yearRaw === "string" && yearRaw.length > 0) {
            const parsed = parseInt(yearRaw, 10);
            if (!isNaN(parsed)) year = parsed;
          }

          result.push({ id, title, year, role });

          if (result.length >= limit) break;
        }

        return result;
      },
      [],
    ),
  );
}
