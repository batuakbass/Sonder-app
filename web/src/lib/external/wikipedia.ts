// Wikipedia REST API wrapper — sayfa özeti ve başlık arama.
// Auth gerektirmez. Kullanıcı aracısı Kozmos olarak ayarlanır.
// Tüm fonksiyonlar hata durumunda güvenli varsayılan döner, hiçbiri throw yapmaz.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";

const REST_BASE = "https://en.wikipedia.org/api/rest_v1";
const OPENSEARCH_BASE = "https://en.wikipedia.org/w/api.php";
const SOURCE = "wikipedia";

const HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

// --- Tip tanımları ---

export interface WikipediaSummary {
  title: string;
  extract: string;
  thumbnailUrl?: string;
  url?: string;
}

// --- İç yardımcı fonksiyonlar ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

// --- Dışa açık fonksiyonlar ---

// OpenSearch API ile eşleşen Wikipedia sayfa başlıklarını döner
export async function searchWikipediaTitles(query: string, limit = 5): Promise<string[]> {
  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 2000);
      if (!ok) return [];

      const params = new URLSearchParams({
        action: "opensearch",
        search: query,
        limit: String(limit),
        format: "json",
        origin: "*",
      });
      const url = `${OPENSEARCH_BASE}?${params.toString()}`;
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Wikipedia HTTP ${res.status}`);
        return [];
      }

      // OpenSearch yanıtı: [sorgu, başlık_dizisi, açıklama_dizisi, url_dizisi]
      const data: unknown = await res.json();
      if (!Array.isArray(data) || !Array.isArray(data[1])) return [];

      return (data[1] as unknown[]).filter((t): t is string => typeof t === "string");
    },
    [] as string[]
  );
}

// REST API ile belirli bir sayfa için özet bilgi döner
export async function getWikipediaSummary(title: string): Promise<WikipediaSummary | null> {
  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot(SOURCE, 2000);
      if (!ok) return null;

      const url = `${REST_BASE}/page/summary/${encodeURIComponent(title)}`;
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 86400 },
      } as RequestInit);

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Wikipedia HTTP ${res.status}`);
        // 404 = sayfa bulunamadı, sessizce null döndür
        return null;
      }

      const data: unknown = await res.json();
      if (!isRecord(data)) return null;

      const pageTitle = str(data["title"]);
      const extract = str(data["extract"]);
      if (!pageTitle || !extract) return null;

      // Küçük resim URL'si iç içe nesnede bulunabilir
      const thumbnail = data["thumbnail"];
      const thumbnailUrl =
        isRecord(thumbnail) && typeof thumbnail["source"] === "string"
          ? thumbnail["source"]
          : undefined;

      // Sayfa bağlantısı content_urls.desktop.page altında
      const contentUrls = data["content_urls"];
      const desktopUrls =
        isRecord(contentUrls) && isRecord(contentUrls["desktop"])
          ? contentUrls["desktop"]
          : undefined;
      const pageUrl =
        desktopUrls && typeof desktopUrls["page"] === "string"
          ? desktopUrls["page"]
          : undefined;

      return {
        title: pageTitle,
        extract,
        thumbnailUrl,
        url: pageUrl,
      };
    },
    null as WikipediaSummary | null
  );
}
