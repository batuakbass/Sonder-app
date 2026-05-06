import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const storedState = req.cookies.get("spotify_oauth_state")?.value;

  // 127.0.0.1'de cookie set edildiği için aynı host'ta kalmalı
  const appBase = "http://127.0.0.1:3000";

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
  const redirectUri = process.env.SPOTIFY_REDIRECT_URI!;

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
    return NextResponse.redirect(`${appBase}/?spotify_error=token_exchange_failed`);
  }

  const tokens = await tokenRes.json();

  const userRes = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const user = await userRes.json();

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
      id: user.id,
      name: user.display_name,
      imageUrl: user.images?.[0]?.url ?? null,
    }),
    { ...cookieOptions, maxAge: 60 * 60 * 24 * 30, httpOnly: false }
  );

  return response;
}
