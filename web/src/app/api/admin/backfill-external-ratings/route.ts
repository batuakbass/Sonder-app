/**
 * POST /api/admin/backfill-external-ratings
 *
 * Wave 7 — idempotent, resumable backfill endpoint.
 * Fills tmdb_vote_average, imdb_rating, metascore, genres for movies/series rows.
 *
 * Wave 16: Core logic moved to lib/admin/backfillExternalRatings.ts.
 * This handler owns HTTP auth/admin-email check + dryRun counting only.
 *
 * Admin-only (ADMIN_EMAILS env whitelist).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { runBackfillBatch } from "@/lib/admin/backfillExternalRatings";
import { z } from "zod";

export const maxDuration = 60;

const InputSchema = z.object({
  scope: z.enum(["movies", "series"]),
  batchSize: z.number().int().min(5).max(100).default(25),
  dryRun: z.boolean().default(false),
});

type Input = z.infer<typeof InputSchema>;

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin.response) return admin.response;

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Supabase admin eksik." }, { status: 503 });

  let input: Input;
  try {
    const body = await req.json();
    input = InputSchema.parse(body);
  } catch (err) {
    return NextResponse.json(
      { error: "Geçersiz istek.", details: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }

  const { scope, batchSize, dryRun } = input;
  const progressId = `external-ratings:${scope}`;

  // dryRun: count + cursor only, no writes
  if (dryRun) {
    const { count } = await sb
      .from(scope)
      .select("*", { count: "exact", head: true });

    const { data: progress } = await sb
      .from("backfill_progress")
      .select("done, cursor, status")
      .eq("id", progressId)
      .maybeSingle();

    return NextResponse.json({
      done: progress?.done ?? 0,
      total: count ?? 0,
      status: progress?.status ?? "pending",
      nextCursor: progress?.cursor ?? null,
      recommendedBatchSize: batchSize,
      partial: false,
      dryRun: true,
    });
  }

  const result = await runBackfillBatch(scope, { batchSize });

  return NextResponse.json({
    done: result.done,
    total: result.total,
    status: result.status,
    nextCursor: result.nextCursor,
    recommendedBatchSize: result.recommendedBatchSize,
    partial: result.errors.length > 0,
    errors: result.errors.length > 0 ? result.errors : undefined,
  });
}
