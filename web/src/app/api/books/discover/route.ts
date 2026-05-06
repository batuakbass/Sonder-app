import { NextRequest, NextResponse } from "next/server";
import type { BookDNA } from "@/store/useBookStore";
import { parseGeminiJSON } from "@/lib/gemini";

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1";
const GEMINI_MODEL = "gemini-2.5-flash";

interface GeminiBookSuggestion {
  title: string;
  author: string;
  reason: string;
}

interface GoogleBooksVolume {
  id: string;
  volumeInfo: {
    title?: string;
    authors?: string[];
    publishedDate?: string;
    description?: string;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    categories?: string[];
    averageRating?: number;
    ratingsCount?: number;
  };
}

interface DiscoverResponseBook {
  googleBooksId: string;
  title: string;
  author: string;
  coverUrl: string;
  year: string;
  overview: string;
  reason: string;
}

type DiscoverBody = {
  userDNA: BookDNA | null;
  favoriteBooks: string[];
  excludeGoogleBooksIds: string[];
};

async function callGeminiJson(apiKey: string, prompt: string, maxOutputTokens = 2048): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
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
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const status = res.status;
    const message: string = errData?.error?.message || "";
    if (status === 429) throw new Error("RATE_LIMIT");
    if (message.includes("QUOTA")) throw new Error("QUOTA_EXHAUSTED");
    throw new Error(`GEMINI_${status}`);
  }

  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (text.trim()) return text;

  const fallbackRes = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(basePayload),
    signal: AbortSignal.timeout(45000),
  });
  if (!fallbackRes.ok) throw new Error("GEMINI_EMPTY_RESPONSE");
  const fallbackData = await fallbackRes.json();
  const fallbackText: string = fallbackData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!fallbackText.trim()) throw new Error("GEMINI_EMPTY_RESPONSE");
  return fallbackText;
}

async function searchGoogleBooks(title: string, author: string, apiKey?: string): Promise<GoogleBooksVolume | null> {
  const q = encodeURIComponent(`intitle:${title} inauthor:${author}`);
  const url = apiKey
    ? `${GOOGLE_BOOKS_BASE}/volumes?q=${q}&maxResults=1&key=${apiKey}`
    : `${GOOGLE_BOOKS_BASE}/volumes?q=${q}&maxResults=1`;
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.items?.[0] || null;
  } catch {
    return null;
  }
}

function buildCoverUrl(volume: GoogleBooksVolume): string {
  const links = volume.volumeInfo?.imageLinks;
  const raw = links?.thumbnail || links?.smallThumbnail || "";
  // Google Books thumbnails come with http; upgrade to https and zoom=1
  return raw.replace("http://", "https://").replace("&zoom=1", "") + (raw ? "&zoom=1" : "");
}

function buildDnaPrompt(userDNA: BookDNA | null, favoriteBooks: string[]): string {
  const dnaSection = userDNA
    ? `Kullanıcının Kitap DNA Profili:
- Tempo (okuma akışı): ${userDNA.pacing}/10
- Ruh Hali (duygusal ton): ${userDNA.mood}/10
- Karmaşıklık (anlatı derinliği): ${userDNA.complexity}/10
- Nesir Stili (yazı üslubu): ${userDNA.prose}/10
- Tercih edilen temalar: ${userDNA.themes.join(", ") || "Belirtilmemiş"}
- Tercih edilen türler: ${userDNA.genres.join(", ") || "Belirtilmemiş"}
- Tercih edilen atmosfer: ${userDNA.atmosphere.join(", ") || "Belirtilmemiş"}`
    : "Kullanıcı henüz bir DNA profili oluşturmamış. Genel yüksek kaliteli edebiyat eserleri öner.";

  const favSection = favoriteBooks.length > 0
    ? `Kullanıcının en çok sevdiği kitaplar: ${favoriteBooks.join(", ")}`
    : "";

  return `Sen deneyimli bir edebiyat eleştirmenisin. Aşağıdaki kullanıcı profiline göre 20 kitap öner.

${dnaSection}
${favSection}

Öneriler çeşitli olsun: klasikler, çağdaş eserler, farklı kültürlerden yazarlar.
Türkçe'ye çevrilmiş olması tercih edilir ama şart değil.

SADECE GEÇERLİ JSON döndür — bir JSON dizisi:
[
  {"title": "Kitap Başlığı", "author": "Yazar Adı", "reason": "Bu kitabın profilinize neden uyduğunu açıklayan 1-2 cümle (Türkçe)"},
  ...
]
Tam olarak 20 öneri ver. Başka metin ekleme.`;
}

export async function POST(request: NextRequest) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const booksApiKey = process.env.GOOGLE_BOOKS_API_KEY;

  if (!geminiKey) {
    return NextResponse.json({ error: "GEMINI_API_KEY eksik." }, { status: 500 });
  }

  let body: DiscoverBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { userDNA, favoriteBooks = [], excludeGoogleBooksIds = [] } = body;
  const excludeSet = new Set(excludeGoogleBooksIds);

  try {
    // Step 1: Gemini generates book suggestions
    const prompt = buildDnaPrompt(userDNA, favoriteBooks);
    const rawText = await callGeminiJson(geminiKey, prompt, 2048);

    let suggestions: GeminiBookSuggestion[] | null = parseGeminiJSON<GeminiBookSuggestion[]>(rawText);
    if (!Array.isArray(suggestions) || suggestions.length === 0) {
      throw new Error("Gemini öneri listesi boş.");
    }

    // Step 2: Enrich with Google Books metadata (parallel, up to 20)
    const enriched: DiscoverResponseBook[] = [];
    await Promise.all(
      suggestions.slice(0, 20).map(async (s) => {
        if (!s.title || !s.author) return;
        try {
          const volume = await searchGoogleBooks(s.title, s.author, booksApiKey);
          if (!volume) return;
          if (excludeSet.has(volume.id)) return;

          const coverUrl = buildCoverUrl(volume);
          if (!coverUrl) return; // skip books without covers

          enriched.push({
            googleBooksId: volume.id,
            title: volume.volumeInfo.title || s.title,
            author: volume.volumeInfo.authors?.[0] || s.author,
            coverUrl,
            year: volume.volumeInfo.publishedDate?.split("-")[0] || "",
            overview: volume.volumeInfo.description?.slice(0, 300) || "",
            reason: s.reason,
          });
        } catch {
          // silent: skip books where Google Books lookup fails
        }
      })
    );

    // Deduplicate by googleBooksId
    const seen = new Set<string>();
    const unique = enriched.filter((b) => {
      if (seen.has(b.googleBooksId)) return false;
      seen.add(b.googleBooksId);
      return true;
    });

    const recommendations = unique.slice(0, 15);

    return NextResponse.json({ recommendations });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/books/discover] Hata:", message);

    if (message === "QUOTA_EXHAUSTED") {
      return NextResponse.json(
        { error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC)." },
        { status: 429 }
      );
    }

    const userMsg = message.includes("RATE_LIMIT")
      ? "Yapay zeka şu an yoğun. Lütfen biraz bekleyip tekrar deneyin."
      : "Keşif motoru şu an çalışmıyor. Kısa süre sonra tekrar deneyin.";

    return NextResponse.json({ error: userMsg }, { status: 503 });
  }
}
