import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getJobStatus } from "@/lib/jobs/track";

export async function GET(req: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  const { jobId } = await params;
  if (!jobId) return NextResponse.json({ error: "jobId eksik." }, { status: 400 });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Job sistemi devre dışı." }, { status: 503 });

  // First try the legacy `jobs` table (DNA batch jobs etc.)
  const { data: legacyData, error: legacyError } = await sb
    .from("jobs")
    .select("id, user_id, kind, status, result, error, created_at, started_at, finished_at")
    .eq("id", jobId)
    .maybeSingle();

  if (!legacyError && legacyData) {
    if ((legacyData as { user_id: string }).user_id !== user.id) {
      return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
    }

    const row = legacyData as {
      id: string;
      user_id: string;
      kind: string;
      status: string;
      result: Record<string, unknown> | null;
      error: string | null;
      created_at: string;
      started_at: string | null;
      finished_at: string | null;
    };

    return NextResponse.json({
      id: row.id,
      kind: row.kind,
      status: row.status,
      result: row.result,
      error: row.error,
      attempts: 1,
      timestamps: {
        created: row.created_at,
        started: row.started_at,
        finished: row.finished_at,
      },
    });
  }

  // Try `background_jobs` table (W13.6 jobs)
  const bgJob = await getJobStatus(jobId);
  if (!bgJob) {
    return NextResponse.json({ error: "İş bulunamadı." }, { status: 404 });
  }

  // Verify ownership via background_jobs table
  const { data: ownerData } = await sb
    .from("background_jobs")
    .select("user_id, payload")
    .eq("id", jobId)
    .single();

  if (!ownerData) {
    return NextResponse.json({ error: "İş bulunamadı." }, { status: 404 });
  }

  const ownerRow = ownerData as { user_id: string; payload?: Record<string, unknown> | null };
  if (ownerRow.user_id !== user.id) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
  }

  // Compute progress if payload contains done/total
  let progress: number | undefined;
  const payload = ownerRow.payload ?? {};
  if (
    typeof payload["done"] === "number" &&
    typeof payload["total"] === "number" &&
    (payload["total"] as number) > 0
  ) {
    progress = Math.round(
      ((payload["done"] as number) / (payload["total"] as number)) * 100
    );
  }

  return NextResponse.json({
    id: jobId,
    status: bgJob.status,
    result: bgJob.result,
    error: bgJob.error,
    attempts: bgJob.attempts,
    ...(progress !== undefined ? { progress } : {}),
  });
}
