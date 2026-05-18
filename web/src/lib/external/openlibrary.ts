// Open Library API wrapper — free, no key, CC0.
// All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";
import { withCircuitBreaker } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE = "https://openlibrary.org";
const SOURCE = "openlibrary";

const HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

export interface OlBook {
  key: string;
  title: string;
  authors: string[];
  firstPublishYear?: number;
  subjects: string[];
  coverId?: number;
  isbn?: string;
}

// --- internal helpers ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function normalizeWorkKey(workKey: string): string {
  // Accept "/works/OL12345W" or "OL12345W" — always return just the OL ID
  return workKey.replace(/^\/works\//, "");
}

// Search by title — returns top matches normalized
export async function searchOlBooks(title: string, limit = 5): Promise<OlBook[]> {
  return cacheOrFetch(
    { source: "openlibrary", key: `search-books:${encodeURIComponent(title)}:limit=${limit}`, ttlSeconds: 7 * 24 * 3600 },
    () => withCircuitBreaker<OlBook[]>(
      SOURCE,
      async () => {
        const ok = await acquireSlot(SOURCE, 3000);
        if (!ok) return [];
        const url = `${BASE}/search.json?title=${encodeURIComponent(title)}&limit=${limit}`;
        const res = await fetch(url, {
          headers: HEADERS,
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) throw new Error(`openlibrary search ${res.status}`);

        const data: unknown = await res.json();
        if (!isRecord(data)) return [];

        const docs = data["docs"];
        if (!Array.isArray(docs)) return [];

        const result: OlBook[] = [];

        for (const doc of docs) {
          if (!isRecord(doc)) continue;

          const authorNameRaw = doc["author_name"];
          const authors = Array.isArray(authorNameRaw)
            ? authorNameRaw.filter((a): a is string => typeof a === "string")
            : [];

          const subjectRaw = doc["subject"];
          const subjects = Array.isArray(subjectRaw)
            ? subjectRaw.filter((s): s is string => typeof s === "string").slice(0, 10)
            : [];

          const firstPublishYearRaw = doc["first_publish_year"];
          const firstPublishYear =
            typeof firstPublishYearRaw === "number" ? firstPublishYearRaw : undefined;

          const coverIdRaw = doc["cover_i"];
          const coverId = typeof coverIdRaw === "number" ? coverIdRaw : undefined;

          const isbnRaw = doc["isbn"];
          const isbn = Array.isArray(isbnRaw) && typeof isbnRaw[0] === "string"
            ? isbnRaw[0]
            : undefined;

          result.push({
            key: str(doc["key"]) ?? "",
            title: str(doc["title"]) ?? "",
            authors,
            firstPublishYear,
            subjects,
            coverId,
            isbn,
          });
        }

        return result;
      },
      [],
    ),
  );
}

// Get all subjects (tags) for a work — useful as keywords for DNA
export async function getOlWorkSubjects(workKey: string): Promise<string[]> {
  const id = normalizeWorkKey(workKey);
  return cacheOrFetch(
    { source: "openlibrary", key: `work-subjects:${id}`, ttlSeconds: 7 * 24 * 3600 },
    () => withCircuitBreaker<string[]>(
      SOURCE,
      async () => {
        const ok = await acquireSlot(SOURCE, 3000);
        if (!ok) return [];
        const url = `${BASE}/works/${encodeURIComponent(id)}.json`;
        const res = await fetch(url, {
          headers: HEADERS,
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) throw new Error(`openlibrary work ${res.status}`);

        const data: unknown = await res.json();
        if (!isRecord(data)) return [];

        const subjects = data["subjects"];
        if (!Array.isArray(subjects)) return [];

        return subjects.filter((s): s is string => typeof s === "string");
      },
      [],
    ),
  );
}
