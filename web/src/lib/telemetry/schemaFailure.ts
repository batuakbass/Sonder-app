import { getSupabaseAdmin } from "@/lib/supabase-admin";

const FAILURE_THRESHOLD_24H = 5;
// In-memory disable cache to avoid hitting DB on every check
const disabledSources = new Map<string, number>(); // source -> until-timestamp

const DISABLE_DURATION_MS = 60 * 60 * 1000; // 1 saat devre dışı

/**
 * Bir source için şema fail kaydı oluştur. Eşik aşıldıysa source'u devre dışı bırakır.
 * Errorlar sessizce yutulur (telemetri patlasa bile ana iş devam etmeli).
 */
export async function recordSchemaFailure(
  source: string,
  endpoint: string | null,
  errorMessage: string,
  rawSample?: unknown
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) return;

  try {
    await sb.from("schema_failures").insert({
      source,
      endpoint,
      error_message: errorMessage.slice(0, 500),
      raw_sample: rawSample ? JSON.parse(JSON.stringify(rawSample).slice(0, 500)) : null,
    });

    // Eşik check — son 24h fail sayısı
    const { data } = await sb.rpc("schema_failure_count_24h", { p_source: source });
    const count = typeof data === "number" ? data : 0;
    if (count >= FAILURE_THRESHOLD_24H) {
      disabledSources.set(source, Date.now() + DISABLE_DURATION_MS);
      console.warn(`[telemetry] Source DISABLED ${source} — ${count} fails in 24h`);
    }
  } catch {
    // Telemetri fail → ignore
  }
}

/** Source şu an devre dışı mı? Caller bu true dönüyorsa o source'a fetch atmamalı. */
export function isSourceDisabled(source: string): boolean {
  const until = disabledSources.get(source);
  if (!until) return false;
  if (Date.now() >= until) {
    disabledSources.delete(source);
    return false;
  }
  return true;
}

/** Test/admin için reset. */
export function resetSourceDisable(source?: string): void {
  if (source) disabledSources.delete(source);
  else disabledSources.clear();
}
