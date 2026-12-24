import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";
import { getSpotifyAudioFeatures, type SpotifyAudioFeatures } from "@/lib/external/spotify";

export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  const accessToken = await getSpotifyAccessToken(request);
  if (!accessToken) {
    return NextResponse.json(
      { error: "Spotify hesabı bağlı değil." },
      { status: 401 }
    );
  }

  let body: { trackIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  if (!Array.isArray(body.trackIds) || body.trackIds.length === 0) {
    return NextResponse.json({ error: "trackIds dizisi gerekli." }, { status: 400 });
  }

  const trackIds = body.trackIds.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 200);
  if (trackIds.length === 0) {
    return NextResponse.json({ error: "Geçerli trackId yok." }, { status: 400 });
  }

  const features = await getSpotifyAudioFeatures(accessToken, trackIds);
  const list = Object.values(features);

  if (list.length === 0) {
    return NextResponse.json({ error: "Audio features alınamadı." }, { status: 503 });
  }

  // Averages
  const avg = (key: keyof SpotifyAudioFeatures) => {
    const nums = list.map((f) => f[key]).filter((n): n is number => typeof n === "number");
    return nums.length === 0 ? 0 : nums.reduce((s, n) => s + n, 0) / nums.length;
  };

  return NextResponse.json({
    perTrack: features,
    averages: {
      tempo: Math.round(avg("tempo")),
      energy: +avg("energy").toFixed(3),
      valence: +avg("valence").toFixed(3),
      danceability: +avg("danceability").toFixed(3),
      acousticness: +avg("acousticness").toFixed(3),
      speechiness: +avg("speechiness").toFixed(3),
      loudness: +avg("loudness").toFixed(2),
      instrumentalness: +avg("instrumentalness").toFixed(3),
    },
    count: list.length,
  });
}
