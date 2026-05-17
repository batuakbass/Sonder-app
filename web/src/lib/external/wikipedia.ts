/**
 * Wikipedia API wrapper — hardened with dual endpoint throttle buckets,
 * circuit breaker, multi-fallback strategy, and 72h cache.
 *
 * Wave 11: Activated from dead code + hardened.
 *
 * Fallback chain for getWikipediaSummary:
 *   1. Cache check (72h TTL)
 *   2. REST /page/summary (slot: wikipedia-rest)
 *   3. OpenSearch → REST /page/summary with resolved title (slot: wikipedia-opensearch + wikipedia-rest)
 *   4. Wikidata JSON API fallback (slot: wikipedia-opensearch)
 *   5. null
 *
 * Dual endpoint separate throttle buckets prevent cross-contamination:
 *   - wikipedia-rest: capacity 5, refill 2/s
 *   - wikipedia-opensearch: capacity 5, refill 2/s
 */

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const REST_BASE = "https://en.wikipedia.org/api/rest_v1";
const OPENSEARCH_BASE = "https://en.wikipedia.org/w/api.php";
const WIKIDATA_BASE = "https://www.wikidata.org/w/api.php";
const SOURCE = "wikipedia";

// 72 hours — more aggressive than default 24h (plan requirement)
const WIKIPEDIA_TTL_SECONDS = 259200;

const HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

// --- Tip tanımları ---

/** Legacy shape — kept for backward compatibility with existing callers. */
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
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
}

function firstParagraphs(text: string, count = 2): string {
  const parts = text.split(/\n\n+/).filter((p) => p.trim().length > 0);
  return parts.slice(0, count).join("\n\n");
}

// ─── Strategy 1: REST /page/summary (direct) ─────────────────────────────────

async function _fetchRestSummary(title: string): Promise<string | null> {
  const ok = await acquireSlot("wikipedia-rest", 4000);
  if (!ok) {
    console.warn("[wikipedia] wikipedia-rest slot timeout:", title);
    return null;
  }

  const encoded = encodeURIComponent(title.replace(/\s+/g, "_"));
  const res = await fetch(`${REST_BASE}/page/summary/${encoded}`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) {
      throw new Error(`wikipedia-rest HTTP ${res.status}`);
    }
    return null;
  }

  const data: unknown = await res.json();
  if (!isRecord(data)) return null;

  const extract = str(data["extract"]);
  return extract ? firstParagraphs(extract, 2) : null;
}

// ─── Strategy 2: OpenSearch → REST /page/summary ─────────────────────────────

async function _fetchViaOpenSearch(title: string): Promise<string | null> {
  const okSearch = await acquireSlot("wikipedia-opensearch", 4000);
  if (!okSearch) {
    console.warn("[wikipedia] wikipedia-opensearch slot timeout:", title);
    return null;
  }

  const params = new URLSearchParams({
    action: "opensearch",
    search: title,
    limit: "3",
    namespace: "0",
    format: "json",
    redirects: "resolve",
    origin: "*",
  });

  const res = await fetch(`${OPENSEARCH_BASE}?${params.toString()}`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) {
      throw new Error(`wikipedia-opensearch HTTP ${res.status}`);
    }
    return null;
  }

  const data: unknown = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[1]) || data[1].length === 0) return null;

  const resolvedTitle = String(data[1][0] ?? "");
  if (!resolvedTitle) return null;

  return _fetchRestSummary(resolvedTitle);
}

// ─── Strategy 3: Wikidata JSON API ───────────────────────────────────────────

async function _fetchWikidataFallback(title: string): Promise<string | null> {
  const ok = await acquireSlot("wikipedia-opensearch", 4000);
  if (!ok) return null;

  const params = new URLSearchParams({
    action: "wbsearchentities",
    search: title,
    language: "en",
    format: "json",
    limit: "1",
    type: "item",
    origin: "*",
  });

  const res = await fetch(`${WIKIDATA_BASE}?${params.toString()}`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) return null;

  const data: unknown = await res.json();
  if (!isRecord(data)) return null;

  const search = data["search"];
  if (!Array.isArray(search) || search.length === 0) return null;

  const first = search[0];
  if (!isRecord(first)) return null;

  const description = str(first["description"]);
  const label = str(first["label"]);

  if (!description && !label) return null;
  return [label, description].filter(Boolean).join(" — ");
}

// --- Dışa açık fonksiyonlar ---

// OpenSearch API ile eşleşen Wikipedia sayfa başlıklarını döner
export async function searchWikipediaTitles(query: string, limit = 5): Promise<string[]> {
  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot("wikipedia-opensearch", 2000);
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
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Wikipedia HTTP ${res.status}`);
        return [];
      }

      const data: unknown = await res.json();
      if (!Array.isArray(data) || !Array.isArray(data[1])) return [];

      return (data[1] as unknown[]).filter((t): t is string => typeof t === "string");
    },
    [] as string[]
  );
}

/**
 * Get Wikipedia summary text for a title (film, artist, etc.).
 *
 * Returns first 2 paragraphs of the extract, or null if all strategies fail.
 * Cache TTL: 72h (more aggressive than default 24h).
 * Never throws.
 */
export async function getWikipediaSummary(title: string): Promise<string | null> {
  if (!title || !title.trim()) return null;

  const normalizedTitle = title.trim();

  return withCircuitBreaker(
    SOURCE,
    async () => {
      return cacheOrFetch<string | null>(
        {
          source: "wikipedia",
          key: normalizedTitle,
          ttlSeconds: WIKIPEDIA_TTL_SECONDS,
        },
        async () => {
          // Strategy 1: REST /page/summary (direct)
          try {
            const result = await _fetchRestSummary(normalizedTitle);
            if (result) return result;
          } catch (err) {
            console.warn("[wikipedia] REST summary failed:", normalizedTitle, String(err));
          }

          // Strategy 2: OpenSearch → REST /page/summary (title resolution)
          try {
            const result = await _fetchViaOpenSearch(normalizedTitle);
            if (result) return result;
          } catch (err) {
            console.warn("[wikipedia] OpenSearch fallback failed:", normalizedTitle, String(err));
          }

          // Strategy 3: Wikidata JSON API
          try {
            const result = await _fetchWikidataFallback(normalizedTitle);
            if (result) return result;
          } catch (err) {
            console.warn("[wikipedia] Wikidata fallback failed:", normalizedTitle, String(err));
          }

          console.warn("[wikipedia] All strategies failed for:", normalizedTitle);
          return null;
        }
      );
    },
    null
  );
}

/**
 * Legacy: get full WikipediaSummary object (for backward compatibility).
 * Internally calls getWikipediaSummary and wraps the string result.
 */
export async function getWikipediaSummaryLegacy(title: string): Promise<WikipediaSummary | null> {
  if (!title || !title.trim()) return null;

  return withCircuitBreaker(
    SOURCE,
    async () => {
      const ok = await acquireSlot("wikipedia-rest", 2000);
      if (!ok) return null;

      const encoded = encodeURIComponent(title.replace(/\s+/g, "_"));
      const url = `${REST_BASE}/page/summary/${encoded}`;
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Wikipedia HTTP ${res.status}`);
        return null;
      }

      const data: unknown = await res.json();
      if (!isRecord(data)) return null;

      const pageTitle = str(data["title"]);
      const extract = str(data["extract"]);
      if (!pageTitle || !extract) return null;

      const thumbnail = data["thumbnail"];
      const thumbnailUrl =
        isRecord(thumbnail) && typeof thumbnail["source"] === "string"
          ? (thumbnail["source"] as string)
          : undefined;

      const contentUrls = data["content_urls"];
      const desktopUrls =
        isRecord(contentUrls) && isRecord(contentUrls["desktop"])
          ? contentUrls["desktop"]
          : undefined;
      const pageUrl =
        desktopUrls && typeof desktopUrls["page"] === "string"
          ? (desktopUrls["page"] as string)
          : undefined;

      return { title: pageTitle, extract, thumbnailUrl, url: pageUrl };
    },
    null as WikipediaSummary | null
  );
}
