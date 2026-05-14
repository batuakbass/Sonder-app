import { NextRequest, NextResponse } from "next/server";
import { getSupabaseUser } from "@/lib/auth";

const SPOTIFY_SCOPES = [
  "user-top-read",
  "user-read-recently-played",
  "playlist-modify-private",
  "playlist-modify-public",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-private",
  "user-read-email",
  "user-read-playback-state",
  "user-read-currently-playing",
  "user-library-modify",
  "user-modify-playback-state",
].join(" ");

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const storedState = req.cookies.get("spotify_oauth_state")?.value;

  // Hem localhost hem production'da doğru host'a yönlen.
  const appBase = req.nextUrl.origin;

  if (error) {
    return NextResponse.redirect(`${appBase}/?spotify_error=access_denied`);
  }

  if (!state || state !== storedState) {
    return NextResponse.redirect(`${appBase}/?spotify_error=state_mismatch`);
  }

  if (!code) {
    return NextResponse.redirect(`${appBase}/?spotify_error=no_code`);
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID!;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET!;
  // redirect_uri token exchange'de Spotify'a verdiğimiz URI ile birebir eşleşmeli.
  // Başlatıcı route da dinamik origin kullandığı için burada da aynısını üretiyoruz.
  const redirectUri = `${appBase}/api/auth/spotify/callback`;

  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenRes.ok) {
    const errBody = await tokenRes.text().catch(() => "");
    console.error("[spotify/callback] Token exchange failed:", tokenRes.status, errBody);
    return NextResponse.redirect(`${appBase}/?spotify_error=token_exchange_failed`);
  }

  const tokens = await tokenRes.json();

  const userRes = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const spotifyUser = await userRes.json();

  const response = NextResponse.redirect(`${appBase}/`);

  response.cookies.delete("spotify_oauth_state");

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

  if (tokens.refresh_token) {
    response.cookies.set("spotify_refresh_token", tokens.refresh_token, {
      ...cookieOptions,
      maxAge: 60 * 60 * 24 * 30,
    });
  }

  response.cookies.set(
    "spotify_user",
    JSON.stringify({
      id: spotifyUser.id,
      name: spotifyUser.display_name,
      imageUrl: spotifyUser.images?.[0]?.url ?? null,
    }),
    { ...cookieOptions, maxAge: 60 * 60 * 24 * 30, httpOnly: false }
  );

  // ── Cross-device süreklilik: Gmail kullanıcısı varsa spotify_connections'a upsert ─
  // Anonim kullanıcılar için sadece cookie'ler yeterli; DB row yok.
  try {
    const { user, supabase } = await getSupabaseUser(req);
    if (user && tokens.refresh_token) {
      const { error: upsertErr } = await supabase
        .from("spotify_connections")
        .upsert(
          {
            user_id: user.id,
            spotify_user_id: spotifyUser.id,
            display_name: spotifyUser.display_name ?? null,
            avatar_url: spotifyUser.images?.[0]?.url ?? null,
            refresh_token: tokens.refresh_token,
            scopes: SPOTIFY_SCOPES,
          },
          { onConflict: "user_id" }
        );
      if (upsertErr) {
        console.warn(
          "[spotify/callback] spotify_connections upsert atlandı:",
          upsertErr.message
        );
      }
    }
  } catch (e) {
    // Migration henüz çalıştırılmadıysa sessizce geç — cookie tabanlı flow zaten çalışıyor.
    console.warn("[spotify/callback] Gmail bağlama atlandı:", (e as Error).message);
  }

  return response;
}
