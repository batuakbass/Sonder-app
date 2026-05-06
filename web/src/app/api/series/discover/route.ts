import { NextRequest, NextResponse } from "next/server";
import type { SeriesDNA } from "@/store/useSeriesStore";
import { parseGeminiJSON } from "@/lib/gemini";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";
const GEMINI_MODEL = "gemini-2.5-flash";

interface DiscoverResponseSeries {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
}

type DiscoverBody = {
  userDNA: SeriesDNA | null;
  favoriteSeriess: string[];
  excludeTmdbIds: number[];
};

async function callGeminiJson(apiKey: string, prompt: string, maxOutputTokens = 2048) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.9, // Yüksek sıcaklık = daha çeşitli öneriler
      maxOutputTokens,
    },
  };

  const body = JSON.stringify({
    ...basePayload,
    generationConfig: {
      ...basePayload.generationConfig,
      responseMimeType: "application/json",
    },
  });

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) throw new Error(`GEMINI_${res.status}`);
  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return text;
}

async function fetchJson(url: string) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  return res.json();
}

export async function POST(request: NextRequest) {
  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!tmdbKey || !geminiKey) {
    return NextResponse.json({ error: "API anahtarları eksik." }, { status: 500 });
  }

  let body: DiscoverBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { userDNA, favoriteSeriess = [], excludeTmdbIds = [] } = body;
  const excludeSet = new Set(excludeTmdbIds);

  const dnaContext = userDNA
    ? `
Atmosfer: ${userDNA.atmosphere.join(", ")}
Temalar: ${userDNA.themes.join(", ")}
Sinematografi: ${userDNA.cinematography.join(", ")}
Tempo: ${userDNA.pacing}/10, Ruh Hali: ${userDNA.mood}/10, Karmaşıklık: ${userDNA.complexity}/10`
    : "Kullanıcının henüz analiz edilmiş DNA profili yok. Sadece sevdiği dizilere dayanarak zevkini tahmin et.";

  const prompt = `Sen uzman bir dizi (TV Series) küratörüsün. Kullanıcıya birbirinden tamamen farklı (ana akım, kült, mini dizi, uluslararası), daha önce önerilmemiş 15 harika DİZİ önermelisin.

KULLANICI PROFİLİ:
${dnaContext}

Kullanıcının En Sevdiği Diziler: ${favoriteSeriess.length > 0 ? favoriteSeriess.join(", ") : "Henüz yok. Yukarıdaki DNA'ya tam uyan başyapıtlar öner."}

ÖNEMLİ KURALLAR:
1. Her seferinde FARKLI diziler öner. Sürekli popüler olan aynı 10 diziyi önerme. Ufuk açıcı ol. Dışlanacak ID'lerle ilgilenme, sadece çok taze öneriler sun.
2. Dizilerin orijinal (İngilizce/Yerel) adlarını kullan.
3. SADECE GEÇERLİ BİR JSON ARRAY DÖNDÜR. Ek açıklama yazma.

Format:
[
  {
    "title": "Orijinal Dizi Adı (Örn: Succession)",
    "year": "2018",
    "reason": "Neden önerildi? (Kullanıcının DNA'sına veya sevdiği dizilere atıfta bulunarak kısa ve ilgi çekici bir açıklama)"
  }
]
`;

  try {
    const rawAiResponse = await callGeminiJson(geminiKey, prompt);
    let aiSuggestions = parseGeminiJSON<{title: string, year: string, reason: string}[]>(rawAiResponse) || [];

    if (!Array.isArray(aiSuggestions) || aiSuggestions.length === 0) {
      throw new Error("AI geçerli bir dizi listesi döndüremedi.");
    }

    const recommendations: DiscoverResponseSeries[] = [];

    // Her AI önerisi için TMDB'den metadata çek
    await Promise.all(
      aiSuggestions.slice(0, 15).map(async (suggestion) => {
        const query = encodeURIComponent(suggestion.title);
        const url = `${TMDB_BASE}/search/tv?api_key=${tmdbKey}&query=${query}&language=tr-TR&include_adult=false`;
        const data = await fetchJson(url);
        
        const tmdbMatch = data?.results?.[0];
        
        if (tmdbMatch && tmdbMatch.id && !excludeSet.has(tmdbMatch.id) && tmdbMatch.poster_path) {
          recommendations.push({
            tmdbId: tmdbMatch.id,
            title: tmdbMatch.title || tmdbMatch.original_name || suggestion.title,
            posterUrl: `${TMDB_IMG}${tmdbMatch.poster_path}`,
            year: (tmdbMatch.first_air_date || suggestion.year)?.split("-")[0] || "",
            overview: tmdbMatch.overview || "",
            reason: suggestion.reason,
          });
        }
      })
    );

    if (recommendations.length === 0) {
      throw new Error("TMDB eşleşmesi bulunamadı.");
    }

    return NextResponse.json({ recommendations });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/series/discover] Hata:", message);
    return NextResponse.json(
      { error: "Yapay zeka küratörü şu an yoğun. Lütfen tekrar deneyin." },
      { status: 503 }
    );
  }
}
