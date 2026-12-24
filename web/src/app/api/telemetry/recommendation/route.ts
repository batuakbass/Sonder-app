import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  logRecommendationEvent,
  logRecommendationEventsBatch,
  type RecAction,
  type RecSource,
} from "@/lib/telemetry/recommendation";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { recordReward, createBanditStore } from "@/lib/recommender/bandit";

const VALID_ACTIONS = ["shown", "clicked", "rated", "dismissed", "rejected", "loved", "saved", "skipped"] as const;
type TelemetryAction = (typeof VALID_ACTIONS)[number];

const VALID_SOURCES: RecSource[] = [
  "ai",
  "cf",
  "external",
  "cross_domain",
  "bandit",
  "person",
  "cold_start",
];
// Legacy scope accepts both "movie" and "movies" (normalized via mapScope)
const VALID_SCOPES = ["movie", "series", "music", "book", "person"] as const;
type Scope = (typeof VALID_SCOPES)[number];

// Process-wide bandit store (singleton per worker) — rewards accumulate during process lifetime
const PROCESS_BANDIT = createBanditStore();

interface TelemetryBody {
  action: TelemetryAction;
  scope: string;
  extId: string;
  source?: string;
  rating?: number;
}

function isValidBody(x: unknown): x is TelemetryBody {
  if (!x || typeof x !== "object") return false;
  const b = x as Record<string, unknown>;
  return (
    typeof b.action === "string" &&
    VALID_ACTIONS.includes(b.action as TelemetryAction) &&
    typeof b.scope === "string" &&
    typeof b.extId === "string" &&
    b.extId.length > 0
  );
}

// Map Wave 17 scope to telemetry scope
function mapScope(scope: string): "movie" | "series" | "music" | "book" | "person" | null {
  switch (scope) {
    case "movies":
    case "movie":
      return "movie";
    case "series":
      return "series";
    case "music":
      return "music";
    case "book":
      return "book";
    default:
      return null;
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  // Legacy batch mode support
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON." }, { status: 400 });
  }

  const batchBody = rawBody as Record<string, unknown>;

  // Legacy batch mode: { events: [...] }
  if (Array.isArray(batchBody.events)) {
    const legacyValidActions: RecAction[] = ["shown", "clicked", "loved", "saved", "skipped"];
    const valid = batchBody.events.filter((e: unknown) => {
      if (!e || typeof e !== "object") return false;
      const ev = e as Record<string, unknown>;
      const mappedEvScope = mapScope(String(ev.scope ?? ""));
      return (
        mappedEvScope !== null &&
        typeof ev.extId === "string" &&
        ev.extId.length > 0 &&
        legacyValidActions.includes(ev.action as RecAction) &&
        VALID_SOURCES.includes(ev.source as RecSource)
      );
    }) as Array<{ scope: string; extId: string; action: RecAction; source: RecSource; variant?: string; metadata?: Record<string, unknown> }>;

    if (valid.length === 0) {
      return NextResponse.json({ error: "Geçerli event yok." }, { status: 400 });
    }
    const written = await logRecommendationEventsBatch(
      valid.map((e) => ({
        userId: user.id,
        scope: mapScope(e.scope) as "movie" | "series" | "music" | "book" | "person",
        extId: e.extId,
        action: e.action,
        source: e.source,
        variant: e.variant,
        metadata: e.metadata,
      })),
    );
    return NextResponse.json({ written, rejected: batchBody.events.length - valid.length });
  }

  // Legacy single event mode: { event: {...} }
  if (batchBody.event && typeof batchBody.event === "object") {
    const ev = batchBody.event as Record<string, unknown>;
    const legacyValidActions: RecAction[] = ["shown", "clicked", "loved", "saved", "skipped"];
    const mappedEvScope = mapScope(String(ev.scope ?? ""));
    if (
      mappedEvScope !== null &&
      typeof ev.extId === "string" &&
      ev.extId.length > 0 &&
      legacyValidActions.includes(ev.action as RecAction) &&
      VALID_SOURCES.includes(ev.source as RecSource)
    ) {
      const ok = await logRecommendationEvent({
        userId: user.id,
        scope: mappedEvScope,
        extId: ev.extId as string,
        action: ev.action as RecAction,
        source: ev.source as RecSource,
        variant: typeof ev.variant === "string" ? ev.variant : undefined,
        metadata: typeof ev.metadata === "object" && ev.metadata !== null
          ? ev.metadata as Record<string, unknown>
          : undefined,
      });
      return NextResponse.json({ ok });
    }
  }

  // Wave 17 mode: direct { action, scope, extId, source?, rating? }
  if (!isValidBody(rawBody)) {
    return NextResponse.json(
      { error: "action, scope, extId alanları gerekli." },
      { status: 400 },
    );
  }

  const { action, scope, extId, source, rating } = rawBody as TelemetryBody;
  const sb = getSupabaseAdmin();

  if (action === "clicked" || action === "rated") {
    // Bandit reward: success
    if (source && VALID_SOURCES.includes(source as RecSource)) {
      recordReward(source, 1, PROCESS_BANDIT);
    }
    // Update shown_recommendations
    if (sb) {
      void Promise.resolve(
        sb.from("shown_recommendations")
          .update({ user_clicked: true })
          .eq("user_id", user.id)
          .eq("scope", scope)
          .eq("ext_id", String(extId))
      ).then((result) => {
        const { error } = result as { error: { message: string } | null };
        if (error) console.warn("[telemetry] shown_recommendations click update failed", error.message);
      }).catch((err: unknown) => console.warn("[telemetry] shown_recommendations click exception", err));
    }
    // Log to recommendation_events
    const mappedScope = mapScope(scope);
    if (mappedScope && source && VALID_SOURCES.includes(source as RecSource)) {
      void logRecommendationEvent({
        userId: user.id,
        scope: mappedScope,
        extId: String(extId),
        action: "clicked",
        source: source as RecSource,
        metadata: action === "rated" && typeof rating === "number" ? { rating } : undefined,
      });
    }
  }

  if (action === "dismissed" || action === "rejected") {
    // Bandit reward: failure
    if (source && VALID_SOURCES.includes(source as RecSource)) {
      recordReward(source, 0, PROCESS_BANDIT);
    }
    // Update shown_recommendations
    if (sb) {
      void Promise.resolve(
        sb.from("shown_recommendations")
          .update({ user_dismissed: true })
          .eq("user_id", user.id)
          .eq("scope", scope)
          .eq("ext_id", String(extId))
      ).then((result) => {
        const { error } = result as { error: { message: string } | null };
        if (error) console.warn("[telemetry] shown_recommendations dismiss update failed", error.message);
      }).catch((err: unknown) => console.warn("[telemetry] shown_recommendations dismiss exception", err));
    }
    // Log to recommendation_events
    const mappedScope = mapScope(scope);
    if (mappedScope && source && VALID_SOURCES.includes(source as RecSource)) {
      void logRecommendationEvent({
        userId: user.id,
        scope: mappedScope,
        extId: String(extId),
        action: "skipped",
        source: source as RecSource,
      });
    }
  }

  // "shown" action — zaten discover route bulk insert yapıyor, sadece log için
  if (action === "shown") {
    const mappedScope = mapScope(scope);
    if (mappedScope && source && VALID_SOURCES.includes(source as RecSource)) {
      void logRecommendationEvent({
        userId: user.id,
        scope: mappedScope,
        extId: String(extId),
        action: "shown",
        source: source as RecSource,
      });
    }
  }

  return NextResponse.json({ ok: true });
}
