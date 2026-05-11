import { NextRequest, NextResponse } from "next/server";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
<<<<<<< HEAD

export async function POST(req: NextRequest) {
  const { topGenres, topArtists, excludeArtists } = await req.json();

  if (!Array.isArray(topGenres) || !Array.isArray(topArtists)) {
    return NextResponse.json({ error: "topGenres and topArtists required" }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY!;

  const prompt = `Bir müzik küratörüsün. Kullanıcının playlist'i şu türleri içeriyor: ${topGenres.slice(0, 5).join(", ")}.
En çok dinlenen sanatçılar: ${topArtists.slice(0, 5).join(", ")}.
${excludeArtists?.length ? `Bu sanatçılar hariç tutulsun: ${excludeArtists.slice(0, 10).join(", ")}.` : ""}

Bu profile benzer ama listede olmayan 10 farklı sanatçı öner. Gerçek, var olan sanatçılar olsun.
Sadece JSON yanıt ver:
{ "artists": ["Artist1", "Artist2", "Artist3", "Artist4", "Artist5", "Artist6", "Artist7", "Artist8", "Artist9", "Artist10"] }`;

  let suggestedArtists: string[] = [];

  try {
    const text = await callGemini(apiKey, prompt, {
      model: "flash-lite",
      temperature: 0.7,
      maxOutputTokens: 256,
    });
    const parsed = parseGeminiJSON<{ artists: string[] }>(text);
    if (parsed?.artists) suggestedArtists = parsed.artists.slice(0, 10);
  } catch {
    return NextResponse.json({ error: "gemini_failed" }, { status: 502 });
  }

  if (suggestedArtists.length === 0) {
    return NextResponse.json({ error: "no_suggestions" }, { status: 404 });
  }

  // Her sanatçı için Deezer'da en iyi parçayı ara
  const trackResults = await Promise.all(
    suggestedArtists.map(async (artistName) => {
      try {
        const query = encodeURIComponent(`artist:"${artistName}"`);
        const res = await fetch(`https://api.deezer.com/search?q=${query}&limit=3`);
        if (!res.ok) return null;
        const data = await res.json();
        const track = data.data?.[0];
        if (!track) return null;

        return {
          id: `deezer-${track.id}`,
          deezerId: track.id,
          title: track.title,
          artist: track.artist?.name || artistName,
          artistId: track.artist?.id,
          album: track.album?.title,
          albumArtUrl: track.album?.cover_medium || track.album?.cover,
          previewUrl: track.preview,
          externalUrl: track.link,
          source: "deezer" as const,
        };
      } catch {
        return null;
=======
import { requireAuth } from "@/lib/auth";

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
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Gemini API anahtarı eksik." }, { status: 500 });

  const { topGenres, topArtists, excludeArtists = [], playlistName } = await request.json();

  if (!topGenres?.length && !topArtists?.length) {
    return NextResponse.json({ error: "Analiz verisi eksik." }, { status: 400 });
  }

  // ─── Gemini Flash-Lite ile sanatçı önerisi (~$0.001) ───
  const prompt = `Müzik küratörüsün. Bir Spotify playlist'inin analiz sonuçlarına göre 10 GERÇEK sanatçı öner.

PLAYLIST${playlistName ? ` ("${playlistName}")` : ""} ANALİZİ:
Dominant Türler: ${topGenres.map((g: { genre: string; count: number }) => g.genre).slice(0, 6).join(", ")}
Sık Dinlenen Sanatçılar: ${topArtists.map((a: { name: string }) => a.name).slice(0, 8).join(", ")}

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
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
      }
    })
  );

<<<<<<< HEAD
  const tracks = trackResults.filter(Boolean);

  return NextResponse.json({
    tracks,
    suggestedArtists,
=======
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
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
  });
}
