/**
 * POST /api/admin/reset-library
 *
 * Oturum açmış kullanıcının TÜM kütüphane verisini Supabase'den siler ve
 * localStorage'daki store'ları sıfırlar.
 *
 * KULLANIM SENARYOSU:
 *   - Yanlışlıkla yeni hesaba eski hesabın verileri geçtiyse
 *   - Sıfırdan başlamak istendiğinde
 *
 * DİKKAT: GERİ ALINAMAZ. Supabase'den movies, series, books tabloları
 * mevcut user_id'ye ait tüm satırlar silinir.
 */

import { NextResponse } from "next/server";
import { getSupabaseClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABLES = ["movies", "series", "books"] as const;

export async function POST(req: Request) {
  const supabase = getSupabaseClient();

  // Session kontrolü
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.user?.id) {
    return NextResponse.json({ error: "Oturum açık değil." }, { status: 401 });
  }

  const userId = session.user.id;

  // confirm=true body parametresi zorunlu — yanlışlıkla tetiklenmesin
  let body: { confirm?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // body opsiyonel
  }

  if (!body?.confirm) {
    return NextResponse.json(
      {
        error: 'Bu işlem geri alınamaz. Onaylamak için body\'de {"confirm": true} gönderin.',
        userId,
      },
      { status: 400 }
    );
  }

  const results: Record<string, { deleted: number; error?: string }> = {};

  for (const table of TABLES) {
    const { error, count } = await supabase
      .from(table)
      .delete({ count: "exact" })
      .eq("user_id", userId);

    if (error) {
      results[table] = { deleted: 0, error: error.message };
    } else {
      results[table] = { deleted: count ?? 0 };
    }
  }

  const totalDeleted = Object.values(results).reduce((s, r) => s + r.deleted, 0);
  const hasError = Object.values(results).some((r) => r.error);

  return NextResponse.json({
    success: !hasError,
    userId,
    totalDeleted,
    tables: results,
    message: hasError
      ? "Bazı tablolarda silme hatası oluştu."
      : `${totalDeleted} satır silindi. Sayfa yenilendiğinde kütüphane boş görünür.`,
  });
}
