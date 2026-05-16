// Şema kayması (schema drift) tespiti — dış API'lerin döndürdüğü JSON şemasının
// beklentiden sapıp sapmadığını kontrol eder. Hiçbir zaman throw etmez.

const MAX_DRIFT_ENTRIES = 100;

// Module-level kayıt tamponu — process boyunca yaşar, en fazla 100 giriş
const driftLog: DriftReport[] = [];

export interface SchemaExpectation {
  /** Kaynak adı, örn. "spotify-audio-features" */
  source: string;
  /** Zorunlu anahtarlar — eksikse drift detected=true */
  requiredKeys: readonly string[];
  /** Opsiyonel anahtarlar — eksikse/fazlaysa log tutulur ama detected etkilenmez */
  optionalKeys?: readonly string[];
}

export interface DriftReport {
  source: string;
  /** Herhangi bir zorunlu anahtar eksikse true */
  detected: boolean;
  /** Bulunamayan zorunlu anahtarlar */
  missingKeys: string[];
  /** Beklenen anahtar kümesinde olmayan ekstra anahtarlar */
  unexpectedKeys: string[];
  /** ISO 8601 timestamp */
  sampledAt: string;
}

/**
 * Verilen payload'ı beklenti şemasıyla karşılaştırır ve DriftReport döner.
 * payload null/primitive/array olsa bile güvenle çalışır.
 */
export function validateSchema(
  source: string,
  payload: unknown,
  expectation: SchemaExpectation
): DriftReport {
  const sampledAt = new Date().toISOString();

  // Payload geçerli bir nesne değilse tüm zorunlu anahtarlar eksik say
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return {
      source,
      detected: true,
      missingKeys: [...expectation.requiredKeys],
      unexpectedKeys: [],
      sampledAt,
    };
  }

  const record = payload as Record<string, unknown>;
  const known = new Set<string>([
    ...expectation.requiredKeys,
    ...(expectation.optionalKeys ?? []),
  ]);

  const missingKeys = expectation.requiredKeys.filter((k) => !(k in record));
  const unexpectedKeys = Object.keys(record).filter((k) => !known.has(k));

  return {
    source,
    detected: missingKeys.length > 0,
    missingKeys,
    unexpectedKeys,
    sampledAt,
  };
}

/**
 * Drift raporunu module-level tampona kaydeder.
 * Tampon 100 girişi aşarsa en eski girişler silinir.
 */
export function recordDrift(report: DriftReport): void {
  driftLog.push(report);
  // Tampon kapasitesini koru — FIFO
  if (driftLog.length > MAX_DRIFT_ENTRIES) {
    driftLog.splice(0, driftLog.length - MAX_DRIFT_ENTRIES);
  }
}

/**
 * Son kayıtlı drift raporlarını döner (en yenisi sonda).
 * Referans döndürür — dışarıdan değiştirilmemeli.
 */
export function getRecentDrifts(): DriftReport[] {
  return driftLog.slice();
}
