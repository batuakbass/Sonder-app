/**
 * POST /api/admin/persist-dna
 *
 * Admin-only. Persists batch DNA analysis results back to the database
 * (movies/series tables and the global dna_profiles cache table).
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { PROMPT_VERSION } from "@/lib/prompts/dna/calibration";

export const maxDuration = 30;

interface DnaUpdate {
  id: string;
  tmdbId: number;
  dna: any;
  hasUserSignal: boolean;
}

export async function POST(request: NextRequest) {
  // Auth + admin check
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll() { return cookieStore.getAll(); }, setAll() {} } }
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map((e) => e.trim().toLowerCase()) ?? [];
  if (!adminEmails.includes(user.email.toLowerCase())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Supabase admin client yok" }, { status: 503 });
  }

  let body: { scope?: "movies" | "series"; updates?: DnaUpdate[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON" }, { status: 400 });
  }

  const { scope, updates } = body;
  if (!scope || !updates || !Array.isArray(updates)) {
    return NextResponse.json({ error: "scope ve updates dizisi gerekli." }, { status: 400 });
  }

  if (scope !== "movies" && scope !== "series") {
    return NextResponse.json({ error: "Scope 'movies' veya 'series' olmalı." }, { status: 400 });
  }

  const tasks: Promise<any>[] = [];

  // 1. Update movies or series table rows
  for (const u of updates) {
    tasks.push(
      Promise.resolve(sb.from(scope).update({ dna: u.dna }).eq("id", u.id))
    );
  }

  // 2. Cache signal-less items in dna_profiles
  const cacheRows = updates
    .filter((u) => !u.hasUserSignal)
    .map((u) => ({
      media_type: scope === "movies" ? "movie" : "series",
      external_id: String(u.tmdbId),
      dna: u.dna,
      prompt_version: PROMPT_VERSION,
    }));

  if (cacheRows.length > 0) {
    tasks.push(Promise.resolve(sb.from("dna_profiles").upsert(cacheRows)));
  }

  try {
    await Promise.all(tasks);
    return NextResponse.json({ ok: true, persistedCount: updates.length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Kaydetme başarısız oldu." }, { status: 500 });
  }
}
