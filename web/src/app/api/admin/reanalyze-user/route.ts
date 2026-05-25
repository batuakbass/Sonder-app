/**
 * POST /api/admin/reanalyze-user
 *
 * Admin-only. Sets all movie/series DNA to NULL for a target user and triggers
 * the background library enrichment pipeline via Inngest (library.imported).
 * Also flushes the global dna_profiles cache for that user's items.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { inngest } from "@/lib/inngest/client";

export const maxDuration = 60; // Inngest events might take a few moments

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

  let body: { userId?: string; scope?: "movies" | "series" | "both" };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON payload" }, { status: 400 });
  }

  const { userId, scope } = body;
  if (!userId || !scope) {
    return NextResponse.json({ error: "userId ve scope parametreleri gerekli." }, { status: 400 });
  }

  const results: string[] = [];

  // ─── Scope: Movies ──────────────────────────────────────────────────────────
  if (scope === "movies" || scope === "both") {
    // 1. Get user's movies to clear cache
    const { data: userMovies } = await sb
      .from("movies")
      .select("tmdb_id")
      .eq("user_id", userId);

    if (userMovies && userMovies.length > 0) {
      const tmdbIds = userMovies.map((m) => String(m.tmdb_id)).filter(Boolean);
      
      // Delete from global dna_profiles cache
      const { error: delErr } = await sb
        .from("dna_profiles")
        .delete()
        .eq("media_type", "movie")
        .in("external_id", tmdbIds);

      if (delErr) {
        results.push(`⚠️ Movies DNA cache temizlenemedi: ${delErr.message}`);
      } else {
        results.push(`✅ Movies DNA cache temizlendi (${tmdbIds.length} öğe)`);
      }
    }

    // 2. Reset movies DNA to NULL
    const { error: resetErr, count } = await sb
      .from("movies")
      .update({ dna: null })
      .eq("user_id", userId)
      .not("dna", "is", null);

    if (resetErr) {
      return NextResponse.json({ error: `movies DNA sıfırlanamadı: ${resetErr.message}` }, { status: 500 });
    }
    results.push(`✅ movies DNA'ları sıfırlandı (${count ?? "?"} kayıt)`);

    // 3. Dispatch Inngest event
    try {
      await inngest.send({
        name: "library.imported",
        data: { userId, scope: "movies" },
      });
      results.push("🚀 Inngest 'library.imported' (movies) event tetiklendi");
    } catch (innErr) {
      results.push(`❌ Inngest tetikleme hatası (movies): ${innErr instanceof Error ? innErr.message : String(innErr)}`);
    }
  }

  // ─── Scope: Series ──────────────────────────────────────────────────────────
  if (scope === "series" || scope === "both") {
    // 1. Get user's series to clear cache
    const { data: userSeries } = await sb
      .from("series")
      .select("tmdb_id")
      .eq("user_id", userId);

    if (userSeries && userSeries.length > 0) {
      const tmdbIds = userSeries.map((s) => String(s.tmdb_id)).filter(Boolean);
      
      // Delete from global dna_profiles cache
      const { error: delErr } = await sb
        .from("dna_profiles")
        .delete()
        .eq("media_type", "series")
        .in("external_id", tmdbIds);

      if (delErr) {
        results.push(`⚠️ Series DNA cache temizlenemedi: ${delErr.message}`);
      } else {
        results.push(`✅ Series DNA cache temizlendi (${tmdbIds.length} öğe)`);
      }
    }

    // 2. Reset series DNA to NULL
    const { error: resetErr, count } = await sb
      .from("series")
      .update({ dna: null })
      .eq("user_id", userId)
      .not("dna", "is", null);

    if (resetErr) {
      return NextResponse.json({ error: `series DNA sıfırlanamadı: ${resetErr.message}` }, { status: 500 });
    }
    results.push(`✅ series DNA'ları sıfırlandı (${count ?? "?"} kayıt)`);

    // 3. Dispatch Inngest event
    try {
      await inngest.send({
        name: "library.imported",
        data: { userId, scope: "series" },
      });
      results.push("🚀 Inngest 'library.imported' (series) event tetiklendi");
    } catch (innErr) {
      results.push(`❌ Inngest tetikleme hatası (series): ${innErr instanceof Error ? innErr.message : String(innErr)}`);
    }
  }

  return NextResponse.json({ ok: true, results });
}
