import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import type { BookDNA } from "@/store/useBookStore";
import { parseGeminiJSON } from "@/lib/gemini";

export const maxDuration = 55;

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1";
const GEMINI_MODEL = "gemini-2.0-flash";

async function fetchGoogleBooksDetails(googleBooksId: string, apiKey?: string) {
  const url = apiKey
    ? `${GOOGLE_BOOKS_BASE}/volumes/${googleBooksId}?key=${apiKey}`
    : `${GOOGLE_BOOKS_BASE}/volumes/${googleBooksId}`;
  try {
    const res = await fetch(url, { next: { revalidate: 86400 } });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function callGeminiJson(apiKey: string, prompt: string, maxOutputTokens = 640) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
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
    signal: AbortSignal.timeout(30000),
  });
  if (!fallbackRes.ok) throw new Error("GEMINI_EMPTY_RESPONSE");
  const fallbackData = await fallbackRes.json();
  const fallbackText: string = fallbackData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!fallbackText.trim()) throw new Error("GEMINI_EMPTY_RESPONSE");
  return fallbackText;
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const geminiKey = process.env.GEMINI_API_KEY;
  const booksApiKey = process.env.GOOGLE_BOOKS_API_KEY;

  if (!geminiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY eksik. Kitap DNA analizi için AI servisi etkin değil." },
      { status: 503 }
    );
  }

  let body: { googleBooksId: string; title: string; author: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { googleBooksId, title, author } = body;
  if (!title) {
    return NextResponse.json({ error: "title gerekli." }, { status: 400 });
  }

  let booksContext = `Kitap: "${title}" — Yazar: ${author || "Bilinmeyen"}`;
  if (googleBooksId) {
    try {
      const details = await fetchGoogleBooksDetails(googleBooksId, booksApiKey);
      if (details?.volumeInfo) {
        const info = details.volumeInfo;
        const genres = (info.categories as string[] | undefined)?.join(", ") || "";
        const description = (info.description as string | undefined)?.slice(0, 400) || "";
        const year = (info.publishedDate as string | undefined)?.split("-")[0] || "";
        const pageCount = info.pageCount ? `${info.pageCount} sayfa` : "";
        booksContext = `Kitap: "${title}" (${year})
Yazar: ${author || info.authors?.[0] || "Bilinmeyen"}
Türler: ${genres}
Sayfa Sayısı: ${pageCount}
Açıklama: ${description}`;
      }
    } catch {
      // Google Books başarısız olsa bile Gemini'ye sadece başlık ve yazarla git
    }
  }

  const prompt = `Sen bir edebiyat eleştirmeni ve kitap analistisin. Aşağıdaki kitabın DNA'sını analiz et.

${booksContext}

SADECE TEK SATIR GEÇERLİ JSON döndür (başka açıklama ekleme):
{
  "pacing": <0-10, okuma akışı/temposu: ağır-yavaş=1-3, dengeli=4-6, akıcı-hızlı=7-10>,
  "mood": <0-10, duygusal ton: ağır/karanlık=1-3, dengeli=4-6, aydınlık/umutlu=7-10>,
  "complexity": <0-10, anlatı ve tema karmaşıklığı: sade=1-3, orta=4-6, çok katmanlı=7-10>,
  "prose": <0-10, yazı stili: düz/sade anlatı=1-3, dengeli=4-6, edebi/şiirsel=7-10>,
  "themes": [<max 3 string, örnek: "İntikam", "Kimlik Arayışı", "Aşk", "Savaş", "Varoluş", "Redemption", "Hafıza">],
  "genres": [<max 3 string, örnek: "Klasik Edebiyat", "Distopya", "Gizem-Polisiye", "Bilim Kurgu", "Fantezi", "Tarihî Roman", "Deneme">],
  "atmosphere": [<max 3 string, örnek: "Gotik", "Melankolik", "Adrenalin", "Nostaljik", "Felsefi", "Gergin", "Pastoral", "Epik">]
}
Sadece geçerli ve KISA JSON döndür. Markdown, code block veya ek metin yazma.`;

  try {
    const rawText = await callGeminiJson(geminiKey, prompt, 1400);

    let dna = parseGeminiJSON<BookDNA>(rawText);

    if (!dna) {
      const retryPrompt = `Analyze this book and return ONLY valid JSON with this exact shape:
{"pacing":0,"mood":0,"complexity":0,"prose":0,"themes":[""],"genres":[""],"atmosphere":[""]}
Book: "${title}" by ${author || "Unknown"}`;
      const retryRaw = await callGeminiJson(geminiKey, retryPrompt, 256);
      dna = parseGeminiJSON<BookDNA>(retryRaw);
    }

    if (!dna) throw new Error("JSON parse başarısız");

    dna.pacing = Math.max(0, Math.min(10, dna.pacing ?? 5));
    dna.mood = Math.max(0, Math.min(10, dna.mood ?? 5));
    dna.complexity = Math.max(0, Math.min(10, dna.complexity ?? 5));
    dna.prose = Math.max(0, Math.min(10, dna.prose ?? 5));
    dna.themes = Array.isArray(dna.themes) ? dna.themes.slice(0, 3) : [];
    dna.genres = Array.isArray(dna.genres) ? dna.genres.slice(0, 3) : [];
    dna.atmosphere = Array.isArray(dna.atmosphere) ? dna.atmosphere.slice(0, 3) : [];

    return NextResponse.json({ dna });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/books/analyze-dna] Hata:", message);

    if (message === "QUOTA_EXHAUSTED") {
      return NextResponse.json(
        { error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC)." },
        { status: 429 }
      );
    }

    const userMsg = message.includes("RATE_LIMIT")
      ? "Yapay zeka şu an yoğun. Lütfen biraz bekleyip tekrar deneyin."
      : "DNA analizi şu an yapılamıyor. Birkaç saniye sonra tekrar deneyin.";

    return NextResponse.json({ error: userMsg }, { status: 503 });
  }
}
