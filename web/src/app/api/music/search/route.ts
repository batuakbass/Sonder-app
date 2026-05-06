import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/music/search?q=chet+baker&type=artist|track
 *
 * Deezer Public API üzerinden sanatçı veya şarkı arar.
 * API key gerektirmez — tamamen açık erişim.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q");
  const type = searchParams.get("type") || "artist"; // "artist" | "track"
  const limit = Math.min(parseInt(searchParams.get("limit") || "10"), 25);

  if (!query || query.trim().length < 2) {
    return NextResponse.json(
      { error: "En az 2 karakter giriniz." },
      { status: 400 }
    );
  }

  try {
    const deezerUrl =
      type === "track"
        ? `https://api.deezer.com/search/track?q=${encodeURIComponent(query)}&limit=${limit}&output=json`
        : `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=${limit}&output=json`;

    const res = await fetch(deezerUrl, {
      headers: { "Accept": "application/json" },
      // 5 saniye timeout
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`Deezer API hatası: ${res.status}`);
    }

    const data = await res.json();

    if (type === "track") {
      // Şarkı arama — MusicTrack formatına dönüştür
      const tracks = (data.data || []).map((item: DeezerTrack) => ({
        id: `dz-${item.id}`,
        deezerId: item.id,
        title: item.title,
        artist: item.artist?.name || "Bilinmiyor",
        artistId: item.artist?.id,
        album: item.album?.title,
        albumArtUrl: item.album?.cover_medium,
        previewUrl: item.preview,
        externalUrl: item.link,
        duration: item.duration,
        source: "deezer",
      }));
      return NextResponse.json({ tracks });
    } else {
      // Sanatçı arama — MusicArtist formatına dönüştür
      const artists = (data.data || []).map((item: DeezerArtist) => ({
        id: `dz-artist-${item.id}`,
        deezerId: item.id,
        name: item.name,
        imageUrl: item.picture_medium,
        genres: [],
      }));
      return NextResponse.json({ artists });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/music/search] Hata:", message);
    return NextResponse.json(
      { error: "Müzik arama servisi şu an kullanılamıyor." },
      { status: 502 }
    );
  }
}

// ── Deezer API tip tanımları ──

interface DeezerTrack {
  id: number;
  title: string;
  preview: string;
  link: string;
  duration: number;
  artist: { id: number; name: string };
  album: { title: string; cover_medium: string };
}

interface DeezerArtist {
  id: number;
  name: string;
  picture_medium: string;
}
