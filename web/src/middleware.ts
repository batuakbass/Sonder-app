import { NextRequest, NextResponse } from "next/server";

/**
 * Basit şifre koruması middleware'i.
 * SITE_PASSWORD env değişkeni tanımlıysa, tüm sayfalar (API hariç)
 * bir cookie kontrolünden geçer. Cookie yoksa /gate sayfasına yönlendirir.
 */
export function middleware(request: NextRequest) {
  const sitePassword = process.env.SITE_PASSWORD;

  // Şifre tanımlı değilse korumayı devre dışı bırak
  if (!sitePassword) return NextResponse.next();

  const { pathname } = request.nextUrl;

  // Gate sayfası, gate API'si ve Inngest API'si her zaman erişilebilir olmalı
  if (
    pathname === "/gate" || 
    pathname === "/api/gate" || 
    pathname === "/api/inngest" ||
    pathname.startsWith("/api/inngest/")
  ) {
    return NextResponse.next();
  }

  // Statik dosyalar ve Next.js internal'ları atla
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".svg") ||
    pathname.endsWith(".ico") ||
    pathname.endsWith(".json") ||
    pathname.endsWith(".js") ||
    pathname.endsWith(".css")
  ) {
    return NextResponse.next();
  }

  // Cookie kontrolü
  const authCookie = request.cookies.get("site_auth")?.value;
  if (authCookie === sitePassword) {
    return NextResponse.next();
  }

  // Yetkisiz — gate sayfasına yönlendir
  const gateUrl = request.nextUrl.clone();
  gateUrl.pathname = "/gate";
  return NextResponse.redirect(gateUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
