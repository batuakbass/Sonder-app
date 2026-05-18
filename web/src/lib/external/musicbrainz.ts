// MusicBrainz Web Service v2 wrapper — free, no key, rate-limited to 1 req/sec.
// All functions return safe defaults on error and never throw.

import { acquireSlot } from "./throttle";
import { isOpen, recordSuccess, recordFailure } from "./circuitBreaker";
import { cacheOrFetch } from "@/lib/cache/external";

const BASE = "https://musicbrainz.org/ws/2";

const HEADERS = {
  "User-Agent": "Kozmos/1.0 (https://kozmos.app)",
  Accept: "application/json",
};

export interface MbArtist {
  id: string;
  name: string;
  sortName: string;
  type?: string;
  country?: string;
  beginDate?: string;
  endDate?: string;
}

export interface MbRelation {
  type: string;
  direction: "forward" | "backward";
  targetType: "artist" | "label" | "release-group";
  targetId: string;
  targetName: string;
}

export interface MbReleaseGroup {
  id: string;
  title: string;
  primaryType?: string;
  secondaryTypes?: string[];
  firstReleaseDate?: string;
}

// --- internal helpers ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

// Search artist by name → return best match (MBID lookup)
export async function searchMbArtist(name: string): Promise<MbArtist | null> {
  if (isOpen('musicbrainz')) return null;

  return cacheOrFetch(
    { source: "musicbrainz", key: `search-artist:${name}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("musicbrainz", 5000);
        if (!ok) return null;
        const url = `${BASE}/artist?query=artist:${encodeURIComponent(name)}&limit=1&fmt=json`;
        const res = await fetch(url, {
          headers: HEADERS,
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('musicbrainz');
          }
          return null;
        }

        const data: unknown = await res.json();
        if (!isRecord(data)) {
          recordSuccess('musicbrainz');
          return null;
        }

        const artists = data["artists"];
        if (!Array.isArray(artists) || artists.length === 0) {
          recordSuccess('musicbrainz');
          return null;
        }

        const a = artists[0];
        if (!isRecord(a)) {
          recordSuccess('musicbrainz');
          return null;
        }

        const lifeSpan = isRecord(a["life-span"]) ? a["life-span"] : {};

        recordSuccess('musicbrainz');
        return {
          id: str(a["id"]) ?? "",
          name: str(a["name"]) ?? "",
          sortName: str(a["sort-name"]) ?? "",
          type: str(a["type"]),
          country: str(a["country"]),
          beginDate: str(lifeSpan["begin"]),
          endDate: str(lifeSpan["end"]),
        };
      } catch {
        recordFailure('musicbrainz');
        return null;
      }
    },
  );
}

// Get artist relationships (members, collaborators, influences)
export async function getMbArtistRelations(mbid: string): Promise<MbRelation[]> {
  if (isOpen('musicbrainz')) return [];

  return cacheOrFetch(
    { source: "musicbrainz", key: `artist-relations:${mbid}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("musicbrainz", 5000);
        if (!ok) return [];
        const url = `${BASE}/artist/${encodeURIComponent(mbid)}?inc=artist-rels+label-rels&fmt=json`;
        const res = await fetch(url, {
          headers: HEADERS,
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('musicbrainz');
          }
          return [];
        }

        const data: unknown = await res.json();
        if (!isRecord(data)) {
          recordSuccess('musicbrainz');
          return [];
        }

        const relations = data["relations"];
        if (!Array.isArray(relations)) {
          recordSuccess('musicbrainz');
          return [];
        }

        const result: MbRelation[] = [];

        for (const rel of relations) {
          if (!isRecord(rel)) continue;

          const targetType = str(rel["target-type"]);
          if (targetType !== "artist" && targetType !== "label" && targetType !== "release-group") continue;

          const direction = str(rel["direction"]);
          if (direction !== "forward" && direction !== "backward") continue;

          let targetId = "";
          let targetName = "";

          if (targetType === "artist" && isRecord(rel["artist"])) {
            targetId = str(rel["artist"]["id"]) ?? "";
            targetName = str(rel["artist"]["name"]) ?? "";
          } else if (targetType === "label" && isRecord(rel["label"])) {
            targetId = str(rel["label"]["id"]) ?? "";
            targetName = str(rel["label"]["name"]) ?? "";
          } else if (targetType === "release-group" && isRecord(rel["release-group"])) {
            targetId = str(rel["release-group"]["id"]) ?? "";
            targetName = str(rel["release-group"]["title"]) ?? "";
          }

          if (!targetId) continue;

          result.push({
            type: str(rel["type"]) ?? "",
            direction,
            targetType,
            targetId,
            targetName,
          });
        }

        recordSuccess('musicbrainz');
        return result;
      } catch {
        recordFailure('musicbrainz');
        return [];
      }
    },
  );
}

// Bir sanatçının ilişkili olduğu (collaborator, üye, etkilendiği) diğer sanatçıların
// adlarını döndürür. Öneri pipeline'ında "long-tail" ek aday kaynağı olarak kullanılır.
// - Önce searchMbArtist ile MBID bulur.
// - Sonra getMbArtistRelations ile ilişkileri çeker ve sadece artist-target ilişkilerden
//   müzikal anlamı olan tipleri (member of band, collaboration, supporting musician,
//   founder, subgroup, vocal, performance) seçer; "tribute"/"named after" gibi alakasız
//   ilişkiler dışlanır.
// - Tekrarsız, en fazla `limit` isim döndürür. Hata veya boş input → [].
export async function getRelatedMbArtists(
  artistName: string,
  limit = 5,
): Promise<string[]> {
  if (!artistName || !artistName.trim()) return [];

  try {
    const artist = await searchMbArtist(artistName.trim());
    if (!artist || !artist.id) return [];

    const relations = await getMbArtistRelations(artist.id);
    if (relations.length === 0) return [];

    // Müzikal olarak anlamlı, kullanıcıya öneri olarak sunulabilir relation tipleri.
    // "tribute", "named after", "is person" gibi tipler kasıtlı olarak DIŞLANIR.
    const ALLOWED_TYPES = new Set<string>([
      "member of band",
      "collaboration",
      "supporting musician",
      "founder",
      "subgroup",
      "vocal",
      "performance",
    ]);

    const seen = new Set<string>();
    const names: string[] = [];
    const sourceKey = artist.name.trim().toLowerCase();

    for (const rel of relations) {
      if (rel.targetType !== "artist") continue;
      if (!ALLOWED_TYPES.has(rel.type)) continue;
      if (!rel.targetName) continue;

      const key = rel.targetName.trim().toLowerCase();
      // Kendi seed sanatçımızı tekrar ekleme
      if (!key || key === sourceKey || seen.has(key)) continue;

      seen.add(key);
      names.push(rel.targetName);

      if (names.length >= limit) break;
    }

    return names;
  } catch {
    return [];
  }
}

/**
 * Bir sanatçının influence graph'ını döner: etkilendiği, birlikte çalıştığı,
 * üyesi olduğu diğer sanatçılar. Person-level recommendation için kullanılır.
 *
 * Type mapping (MusicBrainz relation type → bizim taxonomy):
 * - "influenced by" → "influenced_by"
 * - "member of band" / "subgroup" / "founder" → "member_of"
 * - diğer artist relation'ları (collaboration, supporting musician, vocal, performance) → "collaborated"
 *
 * Score: backward direction (etken biz) → 0.7, forward (biz etkilenen) → 0.5.
 */
export async function getInfluenceGraph(
  mbid: string,
): Promise<Array<{ extId: string; name: string; type: "influenced_by" | "collaborated" | "member_of"; score: number }>> {
  if (!mbid) return [];

  const relations = await getMbArtistRelations(mbid);
  if (relations.length === 0) return [];

  const seen = new Set<string>();
  const result: Array<{ extId: string; name: string; type: "influenced_by" | "collaborated" | "member_of"; score: number }> = [];

  const COLLAB_TYPES = new Set<string>([
    "collaboration",
    "supporting musician",
    "vocal",
    "performance",
  ]);
  const MEMBER_TYPES = new Set<string>([
    "member of band",
    "subgroup",
    "founder",
  ]);

  for (const rel of relations) {
    if (rel.targetType !== "artist") continue;
    if (!rel.targetId || !rel.targetName) continue;
    if (seen.has(rel.targetId)) continue;

    let type: "influenced_by" | "collaborated" | "member_of" | null = null;
    if (rel.type === "influenced by") type = "influenced_by";
    else if (MEMBER_TYPES.has(rel.type)) type = "member_of";
    else if (COLLAB_TYPES.has(rel.type)) type = "collaborated";

    if (!type) continue;

    const score = rel.direction === "backward" ? 0.7 : 0.5;

    seen.add(rel.targetId);
    result.push({ extId: rel.targetId, name: rel.targetName, type, score });
  }

  return result;
}

// Get artist release groups (albums)
export async function getMbArtistReleaseGroups(
  mbid: string,
  limit = 25,
): Promise<MbReleaseGroup[]> {
  if (isOpen('musicbrainz')) return [];

  return cacheOrFetch(
    { source: "musicbrainz", key: `artist-release-groups:${mbid}:limit=${limit}`, ttlSeconds: 7 * 24 * 3600 },
    async () => {
      try {
        const ok = await acquireSlot("musicbrainz", 5000);
        if (!ok) return [];
        const url = `${BASE}/release-group?artist=${encodeURIComponent(mbid)}&limit=${limit}&fmt=json`;
        const res = await fetch(url, {
          headers: HEADERS,
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 86400 },
        } as RequestInit);

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            recordFailure('musicbrainz');
          }
          return [];
        }

        const data: unknown = await res.json();
        if (!isRecord(data)) {
          recordSuccess('musicbrainz');
          return [];
        }

        const groups = data["release-groups"];
        if (!Array.isArray(groups)) {
          recordSuccess('musicbrainz');
          return [];
        }

        const result: MbReleaseGroup[] = [];

        for (const g of groups) {
          if (!isRecord(g)) continue;

          const secondaryTypesRaw = g["secondary-types"];
          const secondaryTypes = Array.isArray(secondaryTypesRaw)
            ? secondaryTypesRaw.filter((t): t is string => typeof t === "string")
            : undefined;

          result.push({
            id: str(g["id"]) ?? "",
            title: str(g["title"]) ?? "",
            primaryType: str(g["primary-type"]),
            secondaryTypes: secondaryTypes && secondaryTypes.length > 0 ? secondaryTypes : undefined,
            firstReleaseDate: str(g["first-release-date"]),
          });
        }

        recordSuccess('musicbrainz');
        return result;
      } catch {
        recordFailure('musicbrainz');
        return [];
      }
    },
  );
}
