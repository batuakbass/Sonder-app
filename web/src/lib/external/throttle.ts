/**
 * Per-source token bucket throttle.
 *
 * - MusicBrainz: 1 req/sec (resmi limit)
 * - Discogs: 1 req/sec (auth'suz)
 * - Last.fm: 5 req/sec (resmi)
 * - TMDB: 30 req/sec
 * - Spotify: değişken (~10 req/sec)
 *
 * Kullanım: const ok = await acquireSlot("musicbrainz", 5000);
 *          if (!ok) return null; // 5sn'de slot bulamadıysa abandon et
 *          // ... fetch ...
 */

interface BucketConfig {
  capacity: number;        // max token (burst budget)
  refillPerSec: number;    // saniyede kaç token eklenir
}

const SOURCE_CONFIGS: Record<string, BucketConfig> = {
  musicbrainz: { capacity: 2, refillPerSec: 1 },
  discogs: { capacity: 2, refillPerSec: 1 },
  lastfm: { capacity: 5, refillPerSec: 5 },
  tmdb: { capacity: 30, refillPerSec: 30 },
  spotify: { capacity: 10, refillPerSec: 10 },
  acousticbrainz: { capacity: 5, refillPerSec: 2 },
  openlibrary: { capacity: 5, refillPerSec: 2 },
  wikipedia: { capacity: 5, refillPerSec: 2 },
  // Dual endpoint ayrı bucket (Wave 11: rate-limit hardening)
  "wikipedia-rest": { capacity: 5, refillPerSec: 2 },
  "wikipedia-opensearch": { capacity: 5, refillPerSec: 2 },
};

interface BucketState {
  tokens: number;
  lastRefill: number; // ms timestamp
}

const buckets = new Map<string, BucketState>();

function getOrInitBucket(source: string): { state: BucketState; cfg: BucketConfig } {
  const cfg = SOURCE_CONFIGS[source] || { capacity: 10, refillPerSec: 5 };
  const state = buckets.get(source) || { tokens: cfg.capacity, lastRefill: Date.now() };
  // Refill based on elapsed time
  const now = Date.now();
  const elapsedSec = (now - state.lastRefill) / 1000;
  state.tokens = Math.min(cfg.capacity, state.tokens + elapsedSec * cfg.refillPerSec);
  state.lastRefill = now;
  buckets.set(source, state);
  return { state, cfg };
}

/**
 * Try to acquire a token. Returns true if got one, false if timeout exceeded.
 * Polls every 100ms up to maxWaitMs.
 */
export async function acquireSlot(source: string, maxWaitMs: number = 3000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const { state, cfg } = getOrInitBucket(source);
    if (state.tokens >= 1) {
      state.tokens -= 1;
      buckets.set(source, state);
      return true;
    }
    // wait until next token would arrive
    const waitMs = Math.max(50, Math.min(500, 1000 / cfg.refillPerSec));
    await sleep(waitMs);
  }
  return false;
}

/**
 * Wrap a fetch call with throttle. Returns null if slot not acquired in time.
 */
export async function throttledFetch(
  source: string,
  fn: () => Promise<Response>,
  options?: { maxWaitMs?: number }
): Promise<Response | null> {
  const ok = await acquireSlot(source, options?.maxWaitMs);
  if (!ok) return null;
  return fn();
}

/** Test/admin için: bir source'un anlık token sayısını döner. */
export function getBucketStatus(source: string): { tokens: number; capacity: number; refillPerSec: number } {
  const { state, cfg } = getOrInitBucket(source);
  return { tokens: Math.floor(state.tokens), capacity: cfg.capacity, refillPerSec: cfg.refillPerSec };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
