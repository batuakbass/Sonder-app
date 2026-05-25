/**
 * POST /api/admin/flush-dna-cache
 *
 * Admin-only. dna_profiles global cache'ini temizler ve isteğe bağlı olarak
 * kullanıcının movies/series tablolarındaki DNA alanlarını NULL yapar.
 *
 * Body: { clearUserDna?: boolean }
 *   - clearUserDna=false (default): sadece dna_profiles cache temizlenir
 *   - clearUserDna=true: cache + kullanıcının kendi kütüphanesindeki DNA'lar da sıfırlanır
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

  let body: { clearUserDna?: boolean } = {};
  try { body = await request.json(); } catch { /* default */ }

  const results: string[] = [];

  // 1. dna_profiles cache temizle
  const { error: cacheErr, count: cacheCount } = await sb
    .from("dna_profiles")
    .delete()
    .neq("media_type", "__impossible__"); // tüm satırları sil

  if (cacheErr) {
    results.push(`❌ dna_profiles temizlenemedi: ${cacheErr.message}`);
  } else {
    results.push(`✅ dna_profiles temizlendi (${cacheCount ?? "?"} satır silindi)`);
  }

  // 2. Kullanıcının kendi DNA'larını da sıfırla (opsiyonel)
  if (body.clearUserDna) {
    const { error: movErr, count: movCount } = await sb
      .from("movies")
      .update({ dna: null })
      .eq("user_id", user.id)
      .not("dna", "is", null);

    if (movErr) {
      results.push(`❌ movies DNA sıfırlanamadı: ${movErr.message}`);
    } else {
      results.push(`✅ movies DNA sıfırlandı (${movCount ?? "?"} film)`);
    }

    const { error: serErr, count: serCount } = await sb
      .from("series")
      .update({ dna: null })
      .eq("user_id", user.id)
      .not("dna", "is", null);

    if (serErr) {
      results.push(`❌ series DNA sıfırlanamadı: ${serErr.message}`);
    } else {
      results.push(`✅ series DNA sıfırlandı (${serCount ?? "?"} dizi)`);
    }
  }

  return NextResponse.json({ ok: true, results });
}
