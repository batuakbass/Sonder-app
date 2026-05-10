import { NextRequest, NextResponse } from "next/server";

/**
 * POST /api/gate — şifre doğrulama endpoint'i.
 * Doğruysa site_auth cookie'si set eder ve ana sayfaya yönlendirir.
 */
export async function POST(request: NextRequest) {
  const { password } = await request.json();
  const sitePassword = process.env.SITE_PASSWORD;

  if (!sitePassword || password !== sitePassword) {
    return NextResponse.json({ error: "wrong_password" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set("site_auth", sitePassword, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 90, // 90 gün
  });

  return response;
}
