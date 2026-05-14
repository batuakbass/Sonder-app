import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Supabase OAuth callback handler.
 *
 * Görevler:
 * 1. Supabase session'ını exchange eder ve cookie'lere yazar.
 * 2. Spotify access/refresh token'larını mevcut müzik API rotalarının
 *    beklediği cookie formatına köprüler (geriye dönük uyumluluk).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/?error=no_code`);
  }

  // Redirect hedef response'u önceden oluştur — SSR client cookie'leri buraya yazacak
  const response = NextResponse.redirect(`${origin}/`);

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  const {
    data: { session },
    error,
  } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !session) {
    console.error("[auth/callback] Session exchange hatası:", error?.message);
    return NextResponse.redirect(`${origin}/?error=auth_failed`);
  }

  // ── Spotify cookie köprüsü ────────────────────────────────────────────────
  // Supabase OAuth session'ından Spotify token'larını çıkar ve mevcut
  // /api/spotify/* rotalarının okuduğu httpOnly cookie formatına yaz.
  // SADECE Spotify provider için — Google vb. diğer OAuth provider'lar atlanır.
  const provider =
    (session.user.app_metadata as { provider?: string } | null)?.provider ?? "";

  if (provider === "spotify" && session.provider_token) {
    const meta = session.user.user_metadata ?? {};
    const cookieBase = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/",
    };

    response.cookies.set("spotify_access_token", session.provider_token, {
      ...cookieBase,
      maxAge: session.expires_in ?? 3600,
    });

    if (session.provider_refresh_token) {
      response.cookies.set("spotify_refresh_token", session.provider_refresh_token, {
        ...cookieBase,
        maxAge: 60 * 60 * 24 * 30,
      });
    }

    // Frontend'in okuduğu (httpOnly: false) Spotify kullanıcı profil cookie'si
    response.cookies.set(
      "spotify_user",
      JSON.stringify({
        id: meta.provider_id ?? session.user.id,
        name: meta.full_name ?? meta.name ?? "Kullanıcı",
        imageUrl: meta.avatar_url ?? null,
      }),
      { ...cookieBase, httpOnly: false, maxAge: 60 * 60 * 24 * 30 }
    );
  }

  return response;
}
