/**
 * GET /api/admin/schema-drift
 *
 * Son şema kayması (schema drift) raporlarını döner.
 * Sadece ADMIN_EMAILS listesindeki kullanıcılar erişebilir (büyük/küçük harf duyarsız).
 *
 * Yanıt: { drifts: DriftReport[], count: number }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getRecentDrifts } from "@/lib/external/schemaDrift";

export async function GET(request: NextRequest) {
  try {
    // Kimlik doğrulama
    const user = await requireAuth(request);
    if (!user) {
      return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
    }

    // Admin email allowlist kontrolü (büyük/küçük harf duyarsız)
    const admins = (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    const userEmail = ((user as { email?: string }).email ?? "").toLowerCase();

    if (admins.length === 0 || !admins.includes(userEmail)) {
      return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
    }

    // Drift raporlarını getir
    const drifts = getRecentDrifts();

    return NextResponse.json({ drifts, count: drifts.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[schema-drift] Beklenmeyen hata:", msg);
    return NextResponse.json({ error: "Beklenmeyen hata", message: msg }, { status: 500 });
  }
}
