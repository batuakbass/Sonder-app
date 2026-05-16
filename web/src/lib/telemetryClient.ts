// Client-side fire-and-forget telemetri helper
// Hata olursa sessizce yutar (UX'i bozmasın)

export type ClientRecAction = "clicked" | "loved" | "saved" | "skipped";
export type ClientRecScope = "movie" | "series" | "music" | "book";

export async function logTelemetry(payload: {
  scope: ClientRecScope;
  extId: string;
  action: ClientRecAction;
  source?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await fetch("/api/telemetry/recommendation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: {
          scope: payload.scope,
          extId: payload.extId,
          action: payload.action,
          source: payload.source ?? "ai",
          metadata: payload.metadata,
        },
      }),
      keepalive: true, // sayfa kapanırken bile gönder
    });
  } catch {
    // sessiz fail
  }
}

// Toplu log için
export async function logTelemetryBatch(
  events: Array<{
    scope: ClientRecScope;
    extId: string;
    action: ClientRecAction;
    source?: string;
    metadata?: Record<string, unknown>;
  }>
): Promise<void> {
  if (events.length === 0) return;
  try {
    await fetch("/api/telemetry/recommendation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        events: events.map((e) => ({ ...e, source: e.source ?? "ai" })),
      }),
      keepalive: true,
    });
  } catch {
    /* sessiz */
  }
}
