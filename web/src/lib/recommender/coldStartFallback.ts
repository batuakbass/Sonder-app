import { COLD_START_DEFAULTS, type ColdStartSeedItem } from "./coldStartSeedDefaults";

type FallbackScope = "movies" | "series" | "music" | "books";

// Map caller scope strings to the seed item scope values
const SCOPE_MAP: Record<FallbackScope, ColdStartSeedItem["scope"]> = {
  movies: "movie",
  series: "series",
  music: "music",
  books: "book",
};

/**
 * Returns a weighted-shuffled slice of the cold-start seed pool for the given scope.
 * Never throws. Returns empty array if scope not found.
 */
export function getColdStartFallback(
  scope: FallbackScope | ColdStartSeedItem["scope"],
  limit: number = 12
): ColdStartSeedItem[] {
  // Normalize scope — accept both "movies" and "movie" forms
  const normalizedScope: ColdStartSeedItem["scope"] =
    SCOPE_MAP[scope as FallbackScope] ?? (scope as ColdStartSeedItem["scope"]);

  const pool = COLD_START_DEFAULTS.filter((item) => item.scope === normalizedScope);
  if (pool.length === 0) return [];

  // Weighted shuffle: higher weight → more likely to appear early
  const weighted = pool
    .map((item) => ({ item, sort: Math.random() * item.weight }))
    .sort((a, b) => b.sort - a.sort)
    .map((w) => w.item);

  return weighted.slice(0, limit);
}
