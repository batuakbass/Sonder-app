// Two-layer cache for external API responses (TMDB, Spotify, Last.fm, MusicBrainz, etc.)
// Layer 1: In-memory LRU (process-local, fast, lost on restart)
// Layer 2: Supabase persistent (cross-restart, degrades gracefully if table missing)

// Service-role client kullanılıyor — RLS bypass + browser'a sızmaz.
// SUPABASE_SERVICE_ROLE_KEY env yoksa Supabase katmanı sessizce devre dışı kalır,
// in-memory katman çalışmaya devam eder.
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// ── Types ────────────────────────────────────────────────────────────────────

export interface CacheOptions {
  /** Cache namespace — e.g. "tmdb", "spotify", "lastfm". */
  source: string;
  /** Unique key within the source — e.g. "movie/12345/recs". */
  key: string;
  /** Time-to-live in seconds. Default 86400 (24h). */
  ttlSeconds?: number;
}

interface MemoryEntry {
  payload: unknown;
  expiresAt: number;
}

// ── In-memory LRU ───────────────────────────────────────────────────────────

const MEMORY_MAX_SIZE = 500;
const MEMORY_EVICT_COUNT = 100;
const DEFAULT_TTL_SECONDS = 86400;

// insertion-ordered Map — oldest entries are first
const memoryCache = new Map<string, MemoryEntry>();

function memKey(source: string, key: string): string {
  return `${source}:${key}`;
}

function memGet(source: string, key: string): unknown | null {
  const k = memKey(source, key);
  const entry = memoryCache.get(k);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(k);
    return null;
  }
  // Refresh recency: delete + re-insert moves key to end of Map
  memoryCache.delete(k);
  memoryCache.set(k, entry);
  return entry.payload;
}

function memSet(source: string, key: string, payload: unknown, ttlSeconds: number): void {
  const k = memKey(source, key);
  // Evict oldest 100 if at capacity
  if (memoryCache.size >= MEMORY_MAX_SIZE && !memoryCache.has(k)) {
    let evicted = 0;
    for (const oldKey of memoryCache.keys()) {
      memoryCache.delete(oldKey);
      evicted++;
      if (evicted >= MEMORY_EVICT_COUNT) break;
    }
  }
  memoryCache.set(k, {
    payload,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

/** Clear in-memory only (test/admin use). */
export function clearMemoryCache(): void {
  memoryCache.clear();
}

// ── Supabase persistent layer ────────────────────────────────────────────────

// Log the first Supabase error per session only — avoid log spam
let _supabaseWarnEmitted = false;

function warnOnce(msg: string): void {
  if (!_supabaseWarnEmitted) {
    _supabaseWarnEmitted = true;
    console.warn("[external-cache] Supabase cache unavailable:", msg);
  }
}

async function supabaseGet(source: string, key: string): Promise<unknown | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null; // env tanımlı değil → sessizce devre dışı
  try {
    const { data, error } = await supabase
      .from("external_cache")
      .select("payload, expires_at")
      .eq("source", source)
      .eq("cache_key", key)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (error) {
      warnOnce(error.message);
      return null;
    }
    return data?.payload ?? null;
  } catch (err) {
    warnOnce(err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function supabaseSet(
  source: string,
  key: string,
  payload: unknown,
  ttlSeconds: number
): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  // W20-fix: payload null/undefined ise DB yazma — NOT NULL constraint'e takılır
  if (payload === null || payload === undefined) return;
  try {
    const { error } = await supabase.from("external_cache").upsert({
      source,
      cache_key: key,
      payload,
      expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    });
    if (error) {
      warnOnce(error.message);
    }
  } catch (err) {
    warnOnce(err instanceof Error ? err.message : String(err));
  }
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Read from cache. Returns null if missing or expired.
 * Checks memory first; on miss, checks Supabase and backfills memory.
 */
export async function cacheGet<T>(opts: CacheOptions): Promise<T | null> {
  const { source, key, ttlSeconds = DEFAULT_TTL_SECONDS } = opts;

  // Layer 1: memory
  const memHit = memGet(source, key);
  if (memHit !== null) {
    return memHit as T;
  }

  // Layer 2: Supabase
  const dbHit = await supabaseGet(source, key);
  if (dbHit !== null) {
    // Backfill memory so next read is instant
    memSet(source, key, dbHit, ttlSeconds);
    return dbHit as T;
  }

  return null;
}

/**
 * Write to cache. Both layers are updated.
 * Errors are silently ignored — callers never need to handle cache failures.
 */
export async function cacheSet<T>(opts: CacheOptions, payload: T): Promise<void> {
  const { source, key, ttlSeconds = DEFAULT_TTL_SECONDS } = opts;
  memSet(source, key, payload, ttlSeconds);
  await supabaseSet(source, key, payload, ttlSeconds);
}

/**
 * Convenience: get-or-compute.
 * If the value is cached, returns it immediately.
 * Otherwise calls `fn()`, stores the result in both cache layers, and returns it.
 */
export async function cacheOrFetch<T>(
  opts: CacheOptions,
  fn: () => Promise<T>
): Promise<T> {
  const cached = await cacheGet<T>(opts);
  if (cached !== null) {
    return cached;
  }
  const fresh = await fn();
  await cacheSet(opts, fresh);
  return fresh;
}
