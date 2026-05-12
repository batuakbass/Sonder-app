import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";

// Vercel Hobby plan: default 10s timeout → 55s'ye çıkar (max 60s)
export const maxDuration = 55;

interface RecommendRequestBody {
  tasteProfile: {
    favoriteGenres: string[];
    dislikedGenres: string[];
    favoriteArtists: Array<{ name: string }>;
    favoriteMoods: string[];
  };
  listenHistory: Array<{
    trackId: string;
    reaction: string;
  }>;
  mood?: string;
  excludeTrackIds?: string[];
  currentVibe?: {
    summary: string;
    mood: string;
    topTracks: Array<{ title: string; artist: string }>;
  };
}

interface GeminiRecommendation {
  artists: string[];
  genres: string[];
  reason: string;
}

interface DeezerArtistSearchResult {
  id: number;
  name: string;
}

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

  if (!apiKey) {
    return NextResponse.json(
      { error: "Sunucu yapılandırma hatası: Gemini API anahtarı eksik." },
      { status: 500 }
    );
  }

  let body: RecommendRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Geçersiz istek formatı." },
      { status: 400 }
    );
  }

  const { tasteProfile, mood, excludeTrackIds = [], currentVibe } = body;

  // En az bir tür veya sanatçı gerekli (tür tek başına yeterli)
  // Vibe varsa profil boş olsa bile devam edebilsin
  if (!currentVibe && tasteProfile.favoriteGenres.length === 0 && tasteProfile.favoriteArtists.length === 0) {
    return NextResponse.json(
      { error: "Öneri üretmek için en az 1 müzik türü seçmen gerekiyor." },
      { status: 422 }
    );
  }

  // ─── Adım 1: Gemini'ye profil gönder, sanatçı + tür öner ───
  let geminiResult: GeminiRecommendation;

  try {
    // Vibe varsa, prompt'u vibe odaklı oluştur
    const vibeBlock = currentVibe
      ? `\n\nSPOTIFY GÜNCEL VİBE ANALİZİ (ÖNCELİKLİ — önerileri buna göre şekillendir):
Vibe Özeti: ${currentVibe.summary}
Vibe Ruh Hali: ${currentVibe.mood}
Son Dinlenen Parçalar:\n${currentVibe.topTracks.map((t) => `  - ${t.artist} — ${t.title}`).join("\n")}\n`
      : "";

    const prompt = `Müzik küratörü ve veri analistisin.${currentVibe ? " Kullanıcının Spotify'dan alınan GÜNCEL dinleme verisine ve vibe analizine göre" : " Kullanıcı profiline göre"} 10 GERÇEK sanatçı öner.
${vibeBlock}
SEVDİĞİ TÜRLER: ${tasteProfile.favoriteGenres.join(", ") || "Belirtilmemiş"}
SEVMEDİĞİ TÜRLER: ${tasteProfile.dislikedGenres.join(", ") || "Yok"}
FAVORİ SANATÇILAR: ${tasteProfile.favoriteArtists.map((a) => a.name).join(", ") || "Belirtilmemiş"}
${mood ? `RUH HALİ: ${mood}` : ""}
${currentVibe ? "\nÖNEMLİ: Öneriler kullanıcının GÜNCEL vibe'ına ve son dinlediklerine benzer tarzda olmalı. Favori sanatçı listesini aynen tekrarlama, onlara benzer ama farklı sanatçılar öner." : ""}

Sadece JSON döndür:
{"artists":["Sanatçı1","Sanatçı2","Sanatçı3","Sanatçı4","Sanatçı5","Sanatçı6","Sanatçı7","Sanatçı8","Sanatçı9","Sanatçı10"],"reason":"Önerilerin Türkçe ve yaratıcı bir özeti."}`;

    const rawText = await callGemini(apiKey, prompt, { model: "flash-lite", temperature: 0.7, maxOutputTokens: 1024, maxRetries: 3 });
    const parsed = parseGeminiJSON<GeminiRecommendation>(rawText);

    if (!parsed || !Array.isArray(parsed.artists) || parsed.artists.length === 0) {
      throw new Error("Gemini geçerli yanıt döndürmedi.");
    }
    geminiResult = parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/music/recommend] Gemini hatası:", message);

    // Fallback YOK — kötü eşleşme göstermektense zarif hata döndür
    const userMsg = message.includes("RATE_LIMIT")
      ? `Yapay zeka şu an çok yoğun, ${message.split(":")[1] || 30} saniye sonra tekrar dene.`
      : message.includes("QUOTA")
      ? "Günlük yapay zeka kotası doldu. Yarın tekrar dene."
      : message.includes("503") || message.includes("NETWORK")
      ? "Yapay zeka sunucusu şu an meşgul. 10-15 saniye sonra tekrar dene."
      : "Yapay zeka yanıt veremedi. Birkaç saniye sonra tekrar dene.";

    return NextResponse.json({ error: userMsg }, { status: 503 });
  }

  // ─── Adım 2: Gemini'nin önerdiği sanatçıları Deezer'da ara ───
  const allTracks: DeezerTrack[] = [];

  await Promise.allSettled(
    geminiResult.artists.slice(0, 10).map(async (artistName) => {
      try {
        // Önce sanatçıyı bul
        const artistRes = await fetch(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`,
          { signal: AbortSignal.timeout(8000) }
        );
        const artistData = await artistRes.json();
        const artist: DeezerArtistSearchResult = artistData?.data?.[0];

        if (artist) {
          // Sanatçının top track'lerini çek
          const tracksRes = await fetch(
            `https://api.deezer.com/artist/${artist.id}/top?limit=6`,
            { signal: AbortSignal.timeout(8000) }
          );
          const tracksData = await tracksRes.json();
          const tracks: DeezerTrack[] = tracksData?.data || [];

          // Preview URL'i olan parçaları ekle
          const withPreview = tracks.filter((t) => t.preview);
          if (withPreview.length > 0) {
            withPreview.forEach((track) => allTracks.push(track));
            return; // başarılı, fallback gerekmez
          }
        }

        // Sanatçı bulunamadı veya preview yok → direkt track arama ile fallback
        const searchRes = await fetch(
          `https://api.deezer.com/search?q=${encodeURIComponent(artistName)}&limit=4`,
          { signal: AbortSignal.timeout(8000) }
        );
        const searchData = await searchRes.json();
        (searchData?.data || [])
          .filter((t: DeezerTrack) => t.preview)
          .forEach((t: DeezerTrack) => allTracks.push(t));
      } catch {
        // Tek bir sanatçı hatası tüm isteği durdurmaz
      }
    })
  );

  // ─── Adım 3: Duplike ve geçmiş filtresi ───
  const excludeSet = new Set(excludeTrackIds);
  const seenIds = new Set<number>();

  const filteredTracks = allTracks
    .filter((track) => {
      if (seenIds.has(track.id)) return false;
      if (excludeSet.has(`dz-${track.id}`)) return false;
      seenIds.add(track.id);
      return true;
    })
    .slice(0, 20); // Maksimum 20 öneri

  if (filteredTracks.length === 0) {
    return NextResponse.json(
      { error: "Bu profil için şu an öneri oluşturulamadı. Profilinizi genişletin." },
      { status: 404 }
    );
  }

  // ─── Adım 4: MusicTrack formatına dönüştür ve döndür ───
  const today = new Date().toISOString().split("T")[0];
  const cacheKey = `${today}-${mood || "genel"}`;

  const recommendation = {
    id: `rec-${Date.now()}`,
    tracks: filteredTracks.map((track) => ({
      id: `dz-${track.id}`,
      deezerId: track.id,
      title: track.title,
      artist: track.artist?.name || "Bilinmiyor",
      artistId: track.artist?.id,
      album: track.album?.title,
      albumArtUrl: track.album?.cover_medium,
      previewUrl: track.preview,
      externalUrl: track.link,
      duration: track.duration,
      source: "deezer" as const,
    })),
    reason: geminiResult.reason,
    mood: mood as string | undefined,
    cacheKey,
    generatedAt: new Date().toISOString(),
    isExpired: false,
  };

  return NextResponse.json({ recommendation });
}
