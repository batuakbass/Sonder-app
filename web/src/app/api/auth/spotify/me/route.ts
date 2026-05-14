import { NextRequest, NextResponse } from "next/server";
import { getSupabaseUser } from "@/lib/auth";

const SPOTIFY_USER_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  const userCookie = req.cookies.get("spotify_user")?.value;

  // 1. Hot path: access token + user cookie (taze bağlantı)
  if (accessToken && userCookie) {
    try {
      const user = JSON.parse(userCookie);
      return NextResponse.json({ connected: true, user });
    } catch {
      // Cookie bozuk — Spotify API'ye sor
    }
  }

  if (accessToken) {
    const userRes = await fetch("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userRes.ok) {
      const u = await userRes.json();
      return NextResponse.json({
        connected: true,
        user: {
          id: u.id,
          name: u.display_name,
          imageUrl: u.images?.[0]?.url ?? null,
        },
      });
    }
  }

  // 2. Cookie yok → Gmail user için spotify_connections'a bak (cross-device)
  try {
    const { user: authUser, supabase } = await getSupabaseUser(req);
    if (!authUser) return NextResponse.json({ connected: false });

    const { data: conn, error } = await supabase
      .from("spotify_connections")
      .select("spotify_user_id, display_name, avatar_url, refresh_token")
      .eq("user_id", authUser.id)
      .maybeSingle();

    if (error || !conn) return NextResponse.json({ connected: false });

    // Refresh token ile yeni access token üret ve cookie'leri hidrat et
    const clientId = process.env.SPOTIFY_CLIENT_ID!;
    const clientSecret = process.env.SPOTIFY_CLIENT_SECRET!;
    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: conn.refresh_token,
      }),
    });

    if (!tokenRes.ok) return NextResponse.json({ connected: false });
    const tokens = await tokenRes.json();

    const userPayload = {
      id: conn.spotify_user_id,
      name: conn.display_name ?? "Spotify",
      imageUrl: conn.avatar_url ?? null,
    };

    const response = NextResponse.json({ connected: true, user: userPayload });
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/",
    };
    response.cookies.set("spotify_access_token", tokens.access_token, {
      ...cookieOptions,
      maxAge: tokens.expires_in,
    });
    if (tokens.refresh_token && tokens.refresh_token !== conn.refresh_token) {
      response.cookies.set("spotify_refresh_token", tokens.refresh_token, {
        ...cookieOptions,
        maxAge: SPOTIFY_USER_COOKIE_MAX_AGE,
      });
      // DB'yi de güncelle
      await supabase
        .from("spotify_connections")
        .update({ refresh_token: tokens.refresh_token })
        .eq("user_id", authUser.id);
    } else if (!req.cookies.get("spotify_refresh_token")) {
      response.cookies.set("spotify_refresh_token", conn.refresh_token, {
        ...cookieOptions,
        maxAge: SPOTIFY_USER_COOKIE_MAX_AGE,
      });
    }
    response.cookies.set("spotify_user", JSON.stringify(userPayload), {
      ...cookieOptions,
      httpOnly: false,
      maxAge: SPOTIFY_USER_COOKIE_MAX_AGE,
    });
    return response;
  } catch {
    return NextResponse.json({ connected: false });
  }
}

export async function DELETE(req: NextRequest) {
  const response = NextResponse.json({ success: true });
  response.cookies.delete("spotify_access_token");
  response.cookies.delete("spotify_refresh_token");
  response.cookies.delete("spotify_user");

  // Gmail user varsa DB row'u da sil
  try {
    const { user, supabase } = await getSupabaseUser(req);
    if (user) {
      await supabase.from("spotify_connections").delete().eq("user_id", user.id);
    }
  } catch {
    // Migration yok ya da hata — cookie silmek yeterli
  }

  return response;
}
