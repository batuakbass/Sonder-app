import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { inngest } from "@/lib/inngest/client";
import { randomUUID } from "crypto";

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: { items?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: "items dizisi gerekli." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Job sistemi devre dışı." }, { status: 503 });

  const jobId = randomUUID();

  // Job kaydını oluştur (queued)
  const { error } = await sb.from("jobs").insert({
    id: jobId,
    user_id: user.id,
    kind: "dna-batch-series",
    status: "queued",
    payload: { itemCount: body.items.length },
  });
  if (error) return NextResponse.json({ error: "Job oluşturulamadı." }, { status: 500 });

  // Event tetikle (Inngest fonksiyonu pickup eder)
  await inngest.send({
    name: "dna.batch.requested",
    data: {
      jobId,
      userId: user.id,
      scope: "series",
      items: body.items as Array<{ tmdbId: number; title: string; userRating?: number; userReview?: string; userTags?: string[]; customLists?: string[] }>,
    },
  });

  return NextResponse.json({ jobId, status: "queued" }, { status: 202 });
}
