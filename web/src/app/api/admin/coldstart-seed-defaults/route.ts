/**
 * POST /api/admin/coldstart-seed-defaults
 *
 * Manuel kürate edilmiş 60 başlangıç item'ını cold_start_pool'a upsert eder.
 * Gemini quota dolduğunda veya AI yanıt üretemediğinde fallback seed olarak kullanılır.
 * Sadece ADMIN_EMAILS listesindeki kullanıcılar çağırabilir.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { COLD_START_DEFAULTS } from "@/lib/recommender/coldStartSeedDefaults";

export async function POST(request: NextRequest) {
  // Kimlik doğrulama
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  }

  // Admin email allowlist kontrolü (case-insensitive)
  const admins = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const userEmail = ((user as { email?: string }).email || "").toLowerCase();

  if (admins.length === 0 || !admins.includes(userEmail)) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
  }

  // Supabase admin client
  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Service role key yok." }, { status: 503 });
  }

  // COLD_START_DEFAULTS'u DB satırlarına dönüştür
  const rows = COLD_START_DEFAULTS.map((item) => ({
    scope: item.scope,
    ext_id: item.ext_id,
    title: item.title,
    metadata: item.metadata,
    mood_tags: item.mood_tags,
    era: item.era ?? null,
    curated_by: "manual" as const,
    weight: item.weight,
  }));

  // scope,ext_id unique constraint üzerinden upsert — mevcut AI kayıtlarını ezmez
  const { error, count } = await sb
    .from("cold_start_pool")
    .upsert(rows, { count: "exact", onConflict: "scope,ext_id" });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    inserted: count ?? rows.length,
    total_seed_items: COLD_START_DEFAULTS.length,
  });
}
