/**
 * Task E — Favori centroid'i için istemci-tarafı cache + fetch.
 *
 * Film detayında ve kütüphane kartı DNA panelinde "favorilerine göre"
 * karşılaştırmasını besler. Scope başına 1 kez çekilir; 5 dk TTL.
 *
 * Daha önce bu mantık FilmDetailSheet içindeydi; kütüphane kartları (curator
 * view) da ihtiyaç duyduğu için ortak modüle taşındı.
 */

export type FavCentroid = {
  centroid: Record<string, number>;
  definingAxes?: Array<{ axis: string; label: string; value: number }>;
  sourceCount?: number;
} | null;

const cache = new Map<string, { value: FavCentroid; at: number }>();
const TTL = 5 * 60_000;

export async function fetchFavCentroid(scope: "movies" | "series"): Promise<FavCentroid> {
  const hit = cache.get(scope);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  try {
    const res = await fetch(`/api/profile/favorites?scope=${scope}`, { method: "GET" });
    if (!res.ok) {
      cache.set(scope, { value: null, at: Date.now() });
      return null;
    }
    const data = (await res.json()) as {
      centroid: {
        centroid: Record<string, number>;
        definingAxes?: Array<{ axis: string; label: string; value: number }>;
        sourceCount?: number;
      } | null;
    };
    const value: FavCentroid = data.centroid
      ? {
          centroid: data.centroid.centroid,
          definingAxes: data.centroid.definingAxes,
          sourceCount: data.centroid.sourceCount,
        }
      : null;
    cache.set(scope, { value, at: Date.now() });
    return value;
  } catch {
    return null;
  }
}

/** Favori değişince (FavoritesCard kaydedince) cache'i temizle. */
export function invalidateFavCentroidCache(scope?: "movies" | "series") {
  if (scope) cache.delete(scope);
  else cache.clear();
}
