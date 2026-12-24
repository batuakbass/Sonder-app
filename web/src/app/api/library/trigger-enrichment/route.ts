/**
 * POST /api/library/trigger-enrichment
 *
 * Wave 16 — Server-side trigger for the library enrichment Inngest pipeline.
 * Called by LetterboxdImportModal and SeriesImportModal after import completes.
 *
 * Client components cannot import the Inngest client directly (server-only),
 * so they POST here and this route fires the event.
 *
 * Body: { scope: "movies" | "series" | "music" }
 * Response: { ok: true, eventId: string }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { inngest } from "@/lib/inngest/client";

const VALID_SCOPES = new Set(["movies", "series", "music"]);

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  let body: { scope?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek gövdesi." }, { status: 400 });
  }

  const scope = body.scope;
  if (!scope || !VALID_SCOPES.has(scope)) {
    return NextResponse.json(
      { error: "scope 'movies', 'series' veya 'music' olmalı." },
      { status: 400 }
    );
  }

  const userId = (user as { id: string }).id;

  try {
    const result = await inngest.send({
      name: "library.imported" as never,
      data: { userId, scope },
    });

    return NextResponse.json({
      ok: true,
      eventId: (result as { ids?: string[] }).ids?.[0] ?? null,
    });
  } catch (err) {
    console.error("[trigger-enrichment] Inngest send error:", err);
    return NextResponse.json(
      { error: "Zenginleştirme pipeline'ı başlatılamadı." },
      { status: 500 }
    );
  }
}
