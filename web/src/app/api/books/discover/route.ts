import { NextRequest, NextResponse } from "next/server";
import type { BookDNA } from "@/store/useBookStore";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { logRecommendationEventsBatch } from "@/lib/telemetry/recommendation";
import { assignVariant } from "@/lib/experiments";

export const maxDuration = 55;

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1";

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

async function searchGoogleBooks(title: string, author: string, apiKey?: string): Promise<GoogleBooksVolume | null> {
  // Basit query — intitle:/inauthor: prefix'leri bazen 0 sonuç döndürüyor
  const q = encodeURIComponent(`${title} ${author}`);
  const key = apiKey ? `&key=${apiKey}` : "";
  const url = `${GOOGLE_BOOKS_BASE}/volumes?q=${q}&maxResults=3&langRestrict=tr,en${key}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const data = await res.json();
    // En iyi eşleşmeyi al — başlık benzerliğine göre
    const items: GoogleBooksVolume[] = data?.items || [];
    if (items.length === 0) return null;
    const titleLower = title.toLowerCase();
    const match = items.find(v =>
      v.volumeInfo?.title?.toLowerCase().includes(titleLower.slice(0, 10))
    );
    return match || items[0];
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
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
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
    const rawText = await callGemini(geminiKey, prompt, { temperature: 0.7, maxOutputTokens: 2048, maxRetries: 3, jsonMode: true });

    let suggestions: GeminiBookSuggestion[] | null = parseGeminiJSON<GeminiBookSuggestion[]>(rawText);
    if (!Array.isArray(suggestions) || suggestions.length === 0) {
      throw new Error("Gemini öneri listesi boş.");
    }

    // Step 2: Enrich with Google Books metadata — 5'erli batch'ler (rate limit önlemi)
    const enriched: DiscoverResponseBook[] = [];
    const batchSize = 5;
    for (let i = 0; i < Math.min(suggestions.length, 20); i += batchSize) {
      const batch = suggestions.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (s) => {
          if (!s.title || !s.author) return;
          try {
            const volume = await searchGoogleBooks(s.title, s.author, booksApiKey);
            if (!volume) return;
            if (excludeSet.has(volume.id)) return;

            const coverUrl = buildCoverUrl(volume);

            enriched.push({
              googleBooksId: volume.id,
              title: volume.volumeInfo.title || s.title,
              author: volume.volumeInfo.authors?.[0] || s.author,
              coverUrl: coverUrl || "",
              year: volume.volumeInfo.publishedDate?.split("-")[0] || "",
              overview: volume.volumeInfo.description?.slice(0, 300) || "",
              reason: s.reason,
            });
          } catch {
            // silent: skip books where Google Books lookup fails
          }
        })
      );
      // Batch'ler arası kısa bekleme — rate limit önlemi
      if (i + batchSize < Math.min(suggestions.length, 20)) {
        await new Promise(r => setTimeout(r, 300));
      }
    }

    // Deduplicate by googleBooksId
    const seen = new Set<string>();
    const unique = enriched.filter((b) => {
      if (seen.has(b.googleBooksId)) return false;
      seen.add(b.googleBooksId);
      return true;
    });

    const recommendations = unique.slice(0, 15);

    // FAZ 5.6 / 6.5 — telemetri: gösterilen her kitap için "shown" event'i logla (fire-and-forget)
    if (recommendations.length > 0) {
      const variant = assignVariant(user.id);
      void logRecommendationEventsBatch(
        recommendations.map((item, rank) => ({
          userId: user.id,
          scope: "book" as const,
          extId: item.googleBooksId,
          action: "shown" as const,
          source: "ai" as const,
          variant,
          metadata: { rank },
        }))
      );
    }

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
