import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET(req: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  const { jobId } = await params;
  if (!jobId) return NextResponse.json({ error: "jobId eksik." }, { status: 400 });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Job sistemi devre dışı." }, { status: 503 });

  const { data, error } = await sb
    .from("jobs")
    .select("id, user_id, kind, status, result, error, created_at, started_at, finished_at")
    .eq("id", jobId)
    .maybeSingle();

  if (error || !data) return NextResponse.json({ error: "İş bulunamadı." }, { status: 404 });
  if (data.user_id !== user.id) return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });

  return NextResponse.json({
    id: data.id,
    kind: data.kind,
    status: data.status,
    result: data.result,
    errorMessage: data.error,
    timestamps: {
      created: data.created_at,
      started: data.started_at,
      finished: data.finished_at,
    },
  });
}
