/**
 * External API circuit breaker.
 *
 * - Son N saniyede başarı/fail kaydı tutar
 * - Threshold üstünde cool-down (geçici devre dışı)
 * - Open durumda fonksiyon throw eder ya da fallback değer döner
 *
 * Module-level Map'ler (in-memory, process boyunca):
 * - outcomeWindows: per-source OutcomeRecord[] penceresi
 * - cooldownUntil: per-source cooldown timestamp
 */

export interface CircuitBreakerConfig {
  windowMs?: number;    // default 60_000
  threshold?: number;   // default 0.3 (30% fail oranı)
  minSamples?: number;  // default 5
  cooldownMs?: number;  // default 60_000
}

export interface CircuitState {
  open: boolean;
  failRate: number;
  samples: number;
  openUntil?: number;
}

interface OutcomeRecord {
  ts: number;
  ok: boolean;
}

// Module-level state — process boyunca yaşar
const outcomeWindows = new Map<string, OutcomeRecord[]>();
const cooldownUntil = new Map<string, number>();

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_THRESHOLD = 0.3;
const DEFAULT_MIN_SAMPLES = 5;
const DEFAULT_COOLDOWN_MS = 60_000;

// Source-specific circuit breaker configurations to handle aggressive parallel burst requests
const SOURCE_DEFAULTS: Record<string, Required<CircuitBreakerConfig>> = {
  tmdb: {
    windowMs: 60_000,
    threshold: 0.5,     // Tolerate up to 50% failures in bursts
    minSamples: 15,     // Require a larger sample pool (at least 15) before opening circuit
    cooldownMs: 20_000, // Recover faster (20 seconds instead of 60 seconds)
  },
};

function resolveConfig(source: string, config?: CircuitBreakerConfig): Required<CircuitBreakerConfig> {
  const defaults = SOURCE_DEFAULTS[source] ?? {
    windowMs: DEFAULT_WINDOW_MS,
    threshold: DEFAULT_THRESHOLD,
    minSamples: DEFAULT_MIN_SAMPLES,
    cooldownMs: DEFAULT_COOLDOWN_MS,
  };
  return {
    windowMs: config?.windowMs ?? defaults.windowMs,
    threshold: config?.threshold ?? defaults.threshold,
    minSamples: config?.minSamples ?? defaults.minSamples,
    cooldownMs: config?.cooldownMs ?? defaults.cooldownMs,
  };
}

/**
 * Bir source için başarı kaydeder.
 */
export function recordSuccess(source: string, config?: CircuitBreakerConfig): void {
  _record(source, true, config);
}

/**
 * Bir source için başarısızlık kaydeder. Threshold aşılırsa circuit açılır.
 */
export function recordFailure(source: string, config?: CircuitBreakerConfig): void {
  _record(source, false, config);
}

function _record(source: string, ok: boolean, config?: CircuitBreakerConfig): void {
  const { windowMs, threshold, minSamples, cooldownMs } = resolveConfig(source, config);
  const now = Date.now();

  const arr = outcomeWindows.get(source) ?? [];
  arr.push({ ts: now, ok });

  // Pencere dışını temizle
  while (arr.length > 0 && now - arr[0].ts > windowMs) arr.shift();
  outcomeWindows.set(source, arr);

  if (arr.length >= minSamples) {
    const failures = arr.filter((a) => !a.ok).length;
    const rate = failures / arr.length;
    if (rate >= threshold) {
      cooldownUntil.set(source, now + cooldownMs);
      console.warn(
        `[CircuitBreaker] CIRCUIT OPEN for "${source}" — ${failures}/${arr.length} failed ` +
          `(${(rate * 100).toFixed(0)}%), cooldown ${cooldownMs / 1000}s`
      );
      // Cooldown başlatınca pencereyi sıfırla
      outcomeWindows.set(source, []);
    }
  }
}

/**
 * Source'un circuit'inin açık (cool-down) olup olmadığını döner.
 * Cooldown süresi geçmişse otomatik kapatır.
 */
export function isOpen(source: string): boolean {
  const until = cooldownUntil.get(source);
  if (!until) return false;
  if (Date.now() >= until) {
    cooldownUntil.delete(source);
    return false;
  }
  return true;
}

/**
 * Bir source'un anlık circuit durumunu döner (health check için).
 */
export function getCircuitState(source: string): CircuitState {
  const until = cooldownUntil.get(source);
  const open = isOpen(source);
  const arr = outcomeWindows.get(source) ?? [];
  const failures = arr.filter((a) => !a.ok).length;
  const failRate = arr.length > 0 ? failures / arr.length : 0;

  return {
    open,
    failRate,
    samples: arr.length,
    openUntil: open ? until : undefined,
  };
}

/**
 * Tüm source'ların circuit durumunu döner.
 * /api/health/external endpoint için hazır.
 */
export function getAllCircuitStates(): Record<string, CircuitState> {
  const allSources = new Set<string>([
    ...outcomeWindows.keys(),
    ...cooldownUntil.keys(),
  ]);
  const result: Record<string, CircuitState> = {};
  for (const source of allSources) {
    result[source] = getCircuitState(source);
  }
  return result;
}

/**
 * Bir async fonksiyonu circuit breaker ile sarar.
 *
 * - Circuit açıksa fn çağrılmaz, fallback döner.
 * - fn başarılıysa recordSuccess, hata fırlatırsa recordFailure çağrılır.
 * - Hata hiçbir zaman dışarı fırlatılmaz; fallback döner.
 */
export async function withCircuitBreaker<T>(
  source: string,
  fn: () => Promise<T>,
  fallback: T,
  config?: CircuitBreakerConfig
): Promise<T> {
  if (isOpen(source)) {
    console.warn(`[CircuitBreaker] "${source}" is open — returning fallback`);
    return fallback;
  }

  try {
    const result = await fn();
    recordSuccess(source, config);
    return result;
  } catch (err) {
    console.warn(`[CircuitBreaker] "${source}" threw:`, err);
    recordFailure(source, config);
    return fallback;
  }
}
