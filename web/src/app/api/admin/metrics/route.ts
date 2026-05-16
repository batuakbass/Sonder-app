/**
 * GET /api/admin/metrics
 *
 * Admin metrikleri: recommendation events, variant dönüşüm, DNA kalitesi,
 * cold-start havuz sayısı.
 *
 * Yetkilendirme: Supabase auth + ADMIN_EMAILS env allowlist.
 * Allowlist boşsa veya email eşleşmiyorsa 403.
 * FAZ 6.5 — Telemetri + A/B
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// ─── Tip tanımları ─────────────────────────────────────────────────────────────

interface RecommendationMetricRow {
  source: string;
  action: string;
  variant: string | null;
  cnt: number;
  users: number;
}

interface VariantConversionRow {
  variant: string | null;
  conv_rate: number | null;
  shown_count: number;
}

interface DnaQualityRow {
  media_type: string;
  avg_pacing: number | null;
  avg_mood: number | null;
  avg_complexity: number | null;
  avg_visuality: number | null;
  sample_count: number;
}

interface ColdStartScopeRow {
  scope: string;
  count: number;
}

export interface AdminMetricsResponse {
  events: RecommendationMetricRow[];
  variantConversion: VariantConversionRow[];
  dnaQuality: DnaQualityRow[];
  coldStart: {
    byScope: ColdStartScopeRow[];
  };
}

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest): Promise<NextResponse> {
  // 1. Auth kontrolü
  const user = await requireAuth(req);
  if (!user) {
    return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  }

  // 2. Admin email allowlist kontrolü
  const adminEmails: string[] =
    process.env.ADMIN_EMAILS?.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean) ?? [];

  if (adminEmails.length === 0) {
    return NextResponse.json(
      { error: "ADMIN_EMAILS env tanımlı değil. Erişim reddedildi." },
      { status: 403 }
    );
  }

  const userEmail = ((user as { email?: string }).email ?? "").toLowerCase();
  if (!adminEmails.includes(userEmail)) {
    return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 403 });
  }

  // 3. Supabase admin client
  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json(
      { error: "Supabase admin client kullanılamıyor." },
      { status: 503 }
    );
  }

  // 4. Paralel sorgular (her biri bağımsız; hata olursa boş döner)
  const [eventsResult, conversionResult, dnaQualityResult, coldStartResult] =
    await Promise.allSettled([
      sb
        .from("admin_recommendation_metrics")
        .select("source, action, variant, cnt, users"),
      sb
        .from("admin_variant_conversion")
        .select("variant, conv_rate, shown_count"),
      sb
        .from("admin_dna_quality")
        .select("media_type, avg_pacing, avg_mood, avg_complexity, avg_visuality, sample_count"),
      sb
        .from("cold_start_pool")
        .select("scope")
        .then(({ data, error }) => {
          if (error || !data) return { data: [] as ColdStartScopeRow[] };
          // GROUP BY scope manuel olarak
          const countMap = new Map<string, number>();
          for (const row of data) {
            const scope = (row as { scope: string }).scope;
            countMap.set(scope, (countMap.get(scope) ?? 0) + 1);
          }
          const byScope: ColdStartScopeRow[] = Array.from(countMap.entries()).map(
            ([scope, count]) => ({ scope, count })
          );
          return { data: byScope };
        }),
    ]);

  const events: RecommendationMetricRow[] =
    eventsResult.status === "fulfilled" && eventsResult.value.data
      ? (eventsResult.value.data as RecommendationMetricRow[])
      : [];

  const variantConversion: VariantConversionRow[] =
    conversionResult.status === "fulfilled" && conversionResult.value.data
      ? (conversionResult.value.data as VariantConversionRow[])
      : [];

  const dnaQuality: DnaQualityRow[] =
    dnaQualityResult.status === "fulfilled" && dnaQualityResult.value.data
      ? (dnaQualityResult.value.data as DnaQualityRow[])
      : [];

  const coldStartData =
    coldStartResult.status === "fulfilled"
      ? (coldStartResult.value as { data: ColdStartScopeRow[] }).data
      : [];

  const response: AdminMetricsResponse = {
    events,
    variantConversion,
    dnaQuality,
    coldStart: { byScope: coldStartData },
  };

  return NextResponse.json(response);
}
