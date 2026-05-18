// ListenBrainz API wrapper — benzer sanatçı, kullanıcı istatistikleri ve yeni çıkışlar.
// Kimlik doğrulama: genel endpoint'ler için gerekmez; kullanıcı verisi için
// LISTENBRAINZ_TOKEN env değişkeni varsa Authorization başlığı eklenir.
// Tüm fonksiyonlar hata durumunda güvenli varsayılan döner, asla fırlatmaz.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE = "https://api.listenbrainz.org/1";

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

// ListenBrainz token varsa Authorization başlığı oluşturur.
function lbHeaders(): HeadersInit {
  const token = process.env.LISTENBRAINZ_TOKEN;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (token) {
    headers["Authorization"] = `Token ${token}`;
  }
  return headers;
}

// --- dışa açık fonksiyonlar ---

/**
 * Bir MBID'e göre benzer sanatçıları döner.
 * Endpoint: GET /similar-artists?artist_mbids={mbid}&algorithm=session_based_...
 * Dönen score 0-1 aralığına normalize edilir.
 */
export async function getListenBrainzSimilarArtists(
  mbid: string,
  limit = 10,
): Promise<Array<{ artistMbid: string; name: string; score: number }>> {
  if (!mbid) return [];

  return cacheOrFetch(
    { source: "listenbrainz", key: `similar-artists:${mbid}:limit=${limit}`, ttlSeconds: 24 * 3600 },
    () => withCircuitBreaker(
      "listenbrainz",
      async () => {
        const ok = await acquireSlot("listenbrainz", 3000);
        if (!ok) return [];

        // Uzun algoritmik parametre — API dokümantasyonunda tanımlı varsayılan.
        const algorithm =
          "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";
        const params = new URLSearchParams({
          artist_mbids: mbid,
          algorithm,
        });

        const res = await fetch(`${BASE}/similar-artists?${params.toString()}`, {
          headers: lbHeaders(),
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) return [];

        const data: unknown = await res.json();

        // API yanıtı: { payload: { artists: [{ artist_mbid, name, score }] } }
        if (!isRecord(data)) return [];

        const payload = data["payload"];
        if (!isRecord(payload)) return [];

        const artists = payload["artists"];
        if (!Array.isArray(artists)) return [];

        // Ham score aralığını bulmak için önce min/max hesapla (normalize için).
        const rawScores = artists
          .filter(isRecord)
          .map((a) => num(a["score"]) ?? 0);
        const maxScore = rawScores.length > 0 ? Math.max(...rawScores) : 1;
        const minScore = rawScores.length > 0 ? Math.min(...rawScores) : 0;
        const range = maxScore - minScore || 1; // sıfıra bölmeyi önle

        const result: Array<{ artistMbid: string; name: string; score: number }> = [];

        for (const a of artists) {
          if (!isRecord(a)) continue;

          const artistMbid = str(a["artist_mbid"]) ?? "";
          const name = str(a["name"]) ?? "";
          const rawScore = num(a["score"]) ?? 0;

          if (!artistMbid) continue;

          // 0-1 aralığına normalize et.
          const score = parseFloat(((rawScore - minScore) / range).toFixed(4));

          result.push({ artistMbid, name, score });

          if (result.length >= limit) break;
        }

        return result;
      },
      [],
    ),
  );
}

/**
 * Bir kullanıcının tüm zamanlar içindeki en çok dinlediği sanatçıları döner.
 * Endpoint: GET /stats/user/{username}/artists?count={count}&range=all_time
 * LISTENBRAINZ_TOKEN env değişkeni ayarlıysa kullanıcı verisi çekilebilir.
 */
export async function getListenBrainzTopUserArtists(
  username: string,
  count = 25,
): Promise<Array<{ artistMbid: string; name: string; listenCount: number }>> {
  if (!username) return [];

  return withCircuitBreaker(
    "listenbrainz",
    async () => {
      const ok = await acquireSlot("listenbrainz", 3000);
      if (!ok) return [];

      const params = new URLSearchParams({
        count: String(count),
        range: "all_time",
      });

      const res = await fetch(
        `${BASE}/stats/user/${encodeURIComponent(username)}/artists?${params.toString()}`,
        {
          headers: lbHeaders(),
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit,
      );

      if (!res.ok) return [];

      const data: unknown = await res.json();

      // Yanıt yapısı: { payload: { artists: { artist_mbid, artist_name, listen_count }[] } }
      if (!isRecord(data)) return [];

      const payload = data["payload"];
      if (!isRecord(payload)) return [];

      const artists = payload["artists"];
      if (!Array.isArray(artists)) return [];

      const result: Array<{ artistMbid: string; name: string; listenCount: number }> = [];

      for (const a of artists) {
        if (!isRecord(a)) continue;

        const artistMbid = str(a["artist_mbid"]) ?? "";
        const name = str(a["artist_name"]) ?? "";
        const listenCount = num(a["listen_count"]) ?? 0;

        result.push({ artistMbid, name, listenCount });

        if (result.length >= count) break;
      }

      return result;
    },
    [],
  );
}

/**
 * Son N günde yayınlanan yeni albümleri döner (keşif için).
 * Endpoint: GET /explore/fresh-releases/?days={daysSinceRelease}
 * Yanıt limit parametresi desteklemeyebilir; dönen listeyi istemci tarafında keser.
 */
export async function getListenBrainzFreshReleases(
  daysSinceRelease = 30,
  limit = 50,
): Promise<Array<{ releaseGroupMbid: string; name: string; artistName: string }>> {
  return cacheOrFetch(
    { source: "listenbrainz", key: `fresh-releases:days=${daysSinceRelease}:limit=${limit}`, ttlSeconds: 6 * 3600 },
    () => withCircuitBreaker(
      "listenbrainz",
      async () => {
        const ok = await acquireSlot("listenbrainz", 3000);
        if (!ok) return [];

        const params = new URLSearchParams({
          days: String(daysSinceRelease),
        });

        const res = await fetch(
          `${BASE}/explore/fresh-releases/?${params.toString()}`,
          {
            headers: lbHeaders(),
            signal: AbortSignal.timeout(8000),
            next: { revalidate: 86400 },
          } as RequestInit,
        );

        if (!res.ok) return [];

        const data: unknown = await res.json();

        // Yanıt yapısı: { payload: { releases: [{ release_group_mbid, release_name, artist_credit_name }] } }
        if (!isRecord(data)) return [];

        const payload = data["payload"];
        if (!isRecord(payload)) return [];

        const releases = payload["releases"];
        if (!Array.isArray(releases)) return [];

        const result: Array<{ releaseGroupMbid: string; name: string; artistName: string }> = [];

        for (const r of releases) {
          if (!isRecord(r)) continue;

          const releaseGroupMbid = str(r["release_group_mbid"]) ?? "";
          const name = str(r["release_name"]) ?? "";
          const artistName = str(r["artist_credit_name"]) ?? "";

          if (!releaseGroupMbid) continue;

          result.push({ releaseGroupMbid, name, artistName });

          if (result.length >= limit) break;
        }

        return result;
      },
      [],
    ),
  );
}
