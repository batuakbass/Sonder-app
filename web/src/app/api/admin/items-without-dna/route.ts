/**
 * POST /api/admin/items-without-dna
 *
 * Admin-only. Returns movies or series that do not have DNA data for a target user.
 * Helps the client-side looping batch-enricher run synchronously.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export const maxDuration = 30;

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

  let body: { userId?: string; scope?: "movies" | "series" };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON" }, { status: 400 });
  }

  const { userId, scope } = body;
  if (!userId || !scope) {
    return NextResponse.json({ error: "userId ve scope gerekli." }, { status: 400 });
  }

  if (scope !== "movies" && scope !== "series") {
    return NextResponse.json({ error: "Scope 'movies' veya 'series' olmalı." }, { status: 400 });
  }

  const { data, error } = await sb
    .from(scope)
    .select("id, tmdb_id, title, rating, user_meta")
    .eq("user_id", userId)
    .is("dna", null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (data || []).map((row: any) => ({
    id: row.id,
    tmdbId: row.tmdb_id,
    title: row.title,
    userRating: row.rating,
    userReview: row.user_meta?.userReview,
    userTags: row.user_meta?.userTags,
    customLists: row.user_meta?.customLists,
  }));

  return NextResponse.json({ ok: true, items });
}
