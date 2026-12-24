import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";

interface DeezerTrack {
  id: number;
  title: string;
  preview: string;
  link: string;
  duration: number;
  artist: { id: number; name: string };
  album: { title: string; cover_medium: string };
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Gemini API anahtarı eksik." }, { status: 500 });

  const { topGenres, topArtists, excludeArtists = [], playlistName } = await request.json();

  let genresArray = topGenres;
  if (topGenres?.length && typeof topGenres[0] === 'object') {
    genresArray = topGenres.map((g: any) => g.genre);
  }

  let artistsArray = topArtists;
  if (topArtists?.length && typeof topArtists[0] === 'object') {
    artistsArray = topArtists.map((a: any) => a.name);
  }

  if (!genresArray?.length && !artistsArray?.length) {
    return NextResponse.json({ error: "Analiz verisi eksik." }, { status: 400 });
  }

  // ─── Gemini Flash-Lite ile sanatçı önerisi (~$0.001) ───
  const prompt = `Müzik küratörüsün. Bir Spotify playlist'inin analiz sonuçlarına göre 10 GERÇEK sanatçı öner.

PLAYLIST${playlistName ? ` ("${playlistName}")` : ""} ANALİZİ:
Dominant Türler: ${genresArray.slice(0, 6).join(", ")}
Sık Dinlenen Sanatçılar: ${artistsArray.slice(0, 8).join(", ")}

KURALLAR:
- Listede OLMAYAN ama bu tarzda olan sanatçılar öner
- Bu sanatçıları TEKRARLAMA: ${excludeArtists.slice(0, 10).join(", ") || "yok"}
- Gerçek, aranabilir sanatçı isimleri kullan

Sadece JSON döndür:
{"artists":["Sanatçı1","Sanatçı2","Sanatçı3","Sanatçı4","Sanatçı5","Sanatçı6","Sanatçı7","Sanatçı8","Sanatçı9","Sanatçı10"],"reason":"Bu playlist'e neden uyduklarını Türkçe, 1-2 cümleyle açıkla."}`;

  let suggestedArtists: string[] = [];
  let reason = "Bu tarzda keşfedilmeye değer sanatçılar.";

  try {
    const rawText = await callGemini(apiKey, prompt, {
      model: "flash-lite",
      temperature: 0.7,
      maxOutputTokens: 1024,
    });
    const parsed = parseGeminiJSON<{ artists: string[]; reason: string }>(rawText);
    if (parsed?.artists?.length) {
      suggestedArtists = parsed.artists;
      reason = parsed.reason || reason;
    }
  } catch {
    return NextResponse.json({ error: "Yapay zeka şu an yanıt veremiyor. Tekrar dene." }, { status: 503 });
  }

  // ─── Deezer'da ara ───
  const allTracks: DeezerTrack[] = [];

  await Promise.allSettled(
    suggestedArtists.slice(0, 10).map(async (artistName) => {
      try {
        const artistRes = await fetch(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`,
          { signal: AbortSignal.timeout(6000) }
        );
        const artistData = await artistRes.json();
        const artist = artistData?.data?.[0];

        if (artist) {
          const tracksRes = await fetch(
            `https://api.deezer.com/artist/${artist.id}/top?limit=4`,
            { signal: AbortSignal.timeout(6000) }
          );
          const tracksData = await tracksRes.json();
          const tracks: DeezerTrack[] = (tracksData?.data || []).filter((t: DeezerTrack) => t.preview);
          tracks.forEach((t) => allTracks.push(t));
          if (tracks.length > 0) return;
        }

        // Fallback: direkt arama
        const searchRes = await fetch(
          `https://api.deezer.com/search?q=${encodeURIComponent(artistName)}&limit=3`,
          { signal: AbortSignal.timeout(6000) }
        );
        const searchData = await searchRes.json();
        (searchData?.data || [])
          .filter((t: DeezerTrack) => t.preview)
          .forEach((t: DeezerTrack) => allTracks.push(t));
      } catch {
        // tek sanatçı hatası tüm isteği durdurmasın
      }
    })
  );

  // Duplike temizle
  const seenIds = new Set<number>();
  const filteredTracks = allTracks
    .filter((t) => {
      if (seenIds.has(t.id)) return false;
      seenIds.add(t.id);
      return true;
    })
    .slice(0, 20);

  if (filteredTracks.length === 0) {
    return NextResponse.json({ error: "Bu profil için şu an öneri oluşturulamadı." }, { status: 404 });
  }

  const today = new Date().toISOString().split("T")[0];

  return NextResponse.json({
    tracks: filteredTracks.map((t) => ({
      id: `dz-${t.id}`,
      deezerId: t.id,
      title: t.title,
      artist: t.artist?.name || "Bilinmiyor",
      artistId: t.artist?.id,
      album: t.album?.title,
      albumArtUrl: t.album?.cover_medium,
      previewUrl: t.preview,
      externalUrl: t.link,
      duration: t.duration,
      source: "deezer" as const,
    })),
    suggestedArtists,
    recommendation: {
      id: `pl-rec-${Date.now()}`,
      tracks: filteredTracks.map((t) => ({
        id: `dz-${t.id}`,
        deezerId: t.id,
        title: t.title,
        artist: t.artist?.name || "Bilinmiyor",
        artistId: t.artist?.id,
        album: t.album?.title,
        albumArtUrl: t.album?.cover_medium,
        previewUrl: t.preview,
        externalUrl: t.link,
        duration: t.duration,
        source: "deezer" as const,
      })),
      reason,
      cacheKey: `${today}-playlist-${playlistName || "unknown"}`,
      generatedAt: new Date().toISOString(),
      isExpired: false,
    },
  });
}
