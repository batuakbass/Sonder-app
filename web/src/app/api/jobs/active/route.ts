/**
 * GET /api/jobs/active?kind=library-enrichment
 *
 * Wave 16 — Returns the user's active (queued/running) background jobs
 * of a given kind. Used by EnrichmentStatusBanner to poll job progress.
 *
 * Returns at most 5 most-recent jobs of the requested kind.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  const kind = req.nextUrl.searchParams.get("kind") ?? "library-enrichment";
  const userId = (user as { id: string }).id;

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ jobs: [] });
  }

  const { data, error } = await sb
    .from("background_jobs")
    .select("id, kind, status, payload, result, error, created_at, updated_at")
    .eq("user_id", userId)
    .eq("kind", kind)
    .in("status", ["queued", "running"])
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) {
    console.error("[jobs/active] query error:", error.message);
    return NextResponse.json({ jobs: [] });
  }

  return NextResponse.json({ jobs: data ?? [] });
}
