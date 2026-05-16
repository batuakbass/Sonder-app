import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  logRecommendationEvent,
  logRecommendationEventsBatch,
  type RecAction,
  type RecSource,
} from "@/lib/telemetry/recommendation";

const VALID_ACTIONS: RecAction[] = ["shown", "clicked", "loved", "saved", "skipped"];
const VALID_SOURCES: RecSource[] = [
  "ai",
  "cf",
  "external",
  "cross_domain",
  "bandit",
  "person",
  "cold_start",
];
const VALID_SCOPES = ["movie", "series", "music", "book", "person"] as const;
type Scope = (typeof VALID_SCOPES)[number];

interface SingleEventInput {
  scope: Scope;
  extId: string;
  action: RecAction;
  source: RecSource;
  variant?: string;
  metadata?: Record<string, unknown>;
}

function isValidEvent(x: unknown): x is SingleEventInput {
  if (!x || typeof x !== "object") return false;
  const e = x as Record<string, unknown>;
  return (
    VALID_SCOPES.includes(e.scope as Scope) &&
    typeof e.extId === "string" &&
    e.extId.length > 0 &&
    VALID_ACTIONS.includes(e.action as RecAction) &&
    VALID_SOURCES.includes(e.source as RecSource)
  );
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  }

  let body: { event?: unknown; events?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON." }, { status: 400 });
  }

  // Batch mod
  if (Array.isArray(body.events)) {
    const valid = body.events.filter(isValidEvent);
    if (valid.length === 0) {
      return NextResponse.json({ error: "Geçerli event yok." }, { status: 400 });
    }
    const written = await logRecommendationEventsBatch(
      valid.map((e) => ({ ...e, userId: user.id })),
    );
    return NextResponse.json({ written, rejected: body.events.length - valid.length });
  }

  // Tekli mod
  if (isValidEvent(body.event)) {
    const ok = await logRecommendationEvent({ ...body.event, userId: user.id });
    return NextResponse.json({ ok });
  }

  return NextResponse.json(
    { error: "event veya events alanı gerekli (scope/extId/action/source zorunlu)." },
    { status: 400 },
  );
}
