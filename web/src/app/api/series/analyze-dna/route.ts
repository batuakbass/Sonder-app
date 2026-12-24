import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { analyzeDnaOne, dnaErrorToHttp, type AnalyzeOneInput } from "@/lib/dna/analyzeOne";

export const maxDuration = 55;

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: AnalyzeOneInput;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  if (!body?.tmdbId || !body?.title) {
    return NextResponse.json({ error: "tmdbId ve title gerekli." }, { status: 400 });
  }

  try {
    const dna = await analyzeDnaOne("series", body);
    return NextResponse.json({ dna });
  } catch (err) {
    console.error("[/api/series/analyze-dna] Hata:", err instanceof Error ? err.message : err);
    const { status, error } = dnaErrorToHttp(err);
    return NextResponse.json({ error }, { status });
  }
}
