/**
 * POST /api/admin/backfill-canonical-tags
 *
 * Admin-only endpoint that dispatches a "canonical.tags.backfill.requested"
 * Inngest event. The background job reads all dna_profiles, derives canonical
 * tags via pure compute (no AI), and writes them into item_themes.
 *
 * Body (all optional):
 *   mediaType: "movie" | "series" | "all"  — default "all"
 *   limit:     number                        — max profiles to process, default 5000
 *   dryRun:    boolean                       — count only, no writes, default false
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { inngest } from "@/lib/inngest/client";
import { randomUUID } from "crypto";

export const maxDuration = 10;

export async function POST(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (admin.response) return admin.response;

  let body: {
    mediaType?: "movie" | "series" | "all";
    limit?: number;
    dryRun?: boolean;
  } = {};
  try {
    body = await request.json();
  } catch {
    // empty body is fine — all fields have defaults
  }

  const jobId = randomUUID();

  await inngest.send({
    name: "canonical.tags.backfill.requested",
    data: {
      jobId,
      mediaType: body.mediaType ?? "all",
      limit: typeof body.limit === "number" ? body.limit : 5000,
      dryRun: body.dryRun === true,
    },
  });

  return NextResponse.json({ ok: true, jobId, dispatched: true });
}
