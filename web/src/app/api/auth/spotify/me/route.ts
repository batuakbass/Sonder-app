import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  const userCookie = req.cookies.get("spotify_user")?.value;

  if (!accessToken) {
    return NextResponse.json({ connected: false });
  }

  if (userCookie) {
    try {
      const user = JSON.parse(userCookie);
      return NextResponse.json({ connected: true, user });
    } catch {
      // fall through to API check
    }
  }

  const userRes = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!userRes.ok) {
    return NextResponse.json({ connected: false });
  }

  const user = await userRes.json();
  return NextResponse.json({
    connected: true,
    user: {
      id: user.id,
      name: user.display_name,
      imageUrl: user.images?.[0]?.url ?? null,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const response = NextResponse.json({ success: true });
  response.cookies.delete("spotify_access_token");
  response.cookies.delete("spotify_refresh_token");
  response.cookies.delete("spotify_user");
  return response;
}
