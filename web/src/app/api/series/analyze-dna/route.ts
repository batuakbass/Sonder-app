import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import type { SeriesDNA } from "@/store/useSeriesStore";
import { parseGeminiJSON } from "@/lib/gemini";
import { DNA_ANCHORS, DNA_TAG_RULES, SERIES_FEW_SHOT } from "@/lib/prompts/dna/calibration";
import { getSeriesKeywords } from "@/lib/external/tmdb";
import { extractSeriesSymbolic, formatSymbolicBlock } from "@/lib/recommender/symbolicFeatures";
import {
  validateSeriesDna,
  type DnaValidationContext,
} from "@/lib/recommender/dnaValidator";
import { persistCanonicalTags } from "@/lib/recommender/canonicalTagPersist";

export const maxDuration = 55;

const TMDB_BASE = "https://api.themoviedb.org/3";
const GEMINI_MODEL_PRIMARY = "gemini-2.5-flash-lite";
const GEMINI_MODEL_FALLBACK = "gemini-2.5-flash";

async function fetchTmdbDetails(tmdbId: number, apiKey: string) {
  const res = await fetch(
    `${TMDB_BASE}/tv/${tmdbId}?api_key=${apiKey}&language=en-US&append_to_response=credits`,
    { next: { revalidate: 86400 } }
  );
  if (!res.ok) return null;
  return res.json();
}

async function callGeminiOnce(model: string, apiKey: string, prompt: string, maxOutputTokens: number) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.0,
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
    if (status === 404) throw new Error("MODEL_NOT_FOUND");
    if (status === 429) throw new Error("RATE_LIMIT");
    if (message.includes("QUOTA")) throw new Error("QUOTA_EXHAUSTED");
    throw new Error(`GEMINI_${status}`);
  }

  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (text.trim()) return text;

  // JSON mode boş dönebiliyor; düz modda ikinci deneme.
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

async function callGeminiJson(apiKey: string, prompt: string, maxOutputTokens = 640) {
  try {
    return await callGeminiOnce(GEMINI_MODEL_PRIMARY, apiKey, prompt, maxOutputTokens);
  } catch (err) {
    if (err instanceof Error && err.message === "MODEL_NOT_FOUND") {
      return await callGeminiOnce(GEMINI_MODEL_FALLBACK, apiKey, prompt, maxOutputTokens);
    }
    throw err;
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  const geminiKey = process.env.GEMINI_API_KEY;
  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;

  if (!geminiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY eksik. Dizi DNA analizi için AI servisi etkin değil." },
      { status: 503 }
    );
  }

  let body: {
    tmdbId: number;
    title: string;
    userRating?: number;
    userReview?: string;
    userTags?: string[];
    customLists?: string[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { tmdbId, title, userRating, userReview, userTags, customLists } = body;
  if (!tmdbId || !title) {
    return NextResponse.json({ error: "tmdbId ve title gerekli." }, { status: 400 });
  }

  // TMDB'den dizi detaylarını + keyword'leri paralel çek (FAZ 2.4 symbolic features)
  let tmdbContext = `Dizi: "${title}"`;
  let symbolicBlock = "";
  // Doğrulayıcı için TMDB'den çekilen bağlam bilgileri
  let validationCtxGenres: string[] = [];
  let validationCtxYear: number | undefined;
  let validationCtxVoteAverage: number | undefined;
  if (tmdbKey) {
    try {
      const [details, keywords] = await Promise.all([
        fetchTmdbDetails(tmdbId, tmdbKey),
        getSeriesKeywords(tmdbId).catch(() => []),
      ]);
      if (details) {
        const genreList = (details.genres as { name: string }[])?.map((g) => g.name) ?? [];
        const genres = genreList.join(", ");
        const director = (details.credits?.crew as { job: string; name: string }[])
          ?.find((c) => c.job === "Director")?.name || "";
        const overview = details.overview || "";
        const runtime = details.episode_run_time?.[0] ? `${details.episode_run_time[0]} dakika/bölüm` : (details.runtime ? `${details.runtime} dakika` : "");
        const releaseYear = (details.first_air_date || details.release_date)?.split("-")[0] || "";
        tmdbContext = `Dizi: "${title}" (${releaseYear})
Türler: ${genres}
Yönetmen: ${director}
Süre: ${runtime}
Özet: ${overview.slice(0, 400)}`;

        // Deterministik sinyaller — AI'a anchor olarak ver
        const symbolic = extractSeriesSymbolic(details, keywords);
        symbolicBlock = "\n" + formatSymbolicBlock(symbolic);

        // Doğrulayıcı bağlamını kaydet
        validationCtxGenres = genreList;
        validationCtxYear = releaseYear ? parseInt(releaseYear, 10) : undefined;
        validationCtxVoteAverage =
          typeof details.vote_average === "number" ? details.vote_average : undefined;
      }
    } catch {
      // TMDB başarısız olsa bile Gemini'ye sadece başlıkla git
    }
  }

  // Build optional user signal block (personalizes DNA from the user's own perception)
  const userSignalParts: string[] = [];
  if (typeof userRating === "number" && userRating > 0) {
    userSignalParts.push(`- Kullanıcı puanı: ${userRating}/10 (yüksek puan → atmosphere/themes alanları kullanıcının deneyimine eğilmeli)`);
  }
  if (userTags && userTags.length > 0) {
    userSignalParts.push(`- Kullanıcı etiketleri: ${userTags.slice(0, 8).join(", ")}`);
  }
  if (customLists && customLists.length > 0) {
    userSignalParts.push(`- Kullanıcının özel listelerinde: ${customLists.slice(0, 6).join(" | ")} (bu liste isimleri kullanıcının kürasyon temalarını yansıtır)`);
  }
  if (userReview && userReview.trim()) {
    const trimmed = userReview.trim().slice(0, 600);
    userSignalParts.push(`- Kullanıcı yorumu (DNA atmosphere/themes alanlarını yönlendirir): "${trimmed}"`);
  }
  const userSignalBlock = userSignalParts.length > 0
    ? `\nKULLANICI SİNYALİ (bu diziyi izleyen kullanıcının kendi değerlendirmesi — DNA'yı kullanıcının nasıl algıladığına göre eğ):\n${userSignalParts.join("\n")}\n`
    : "";

  const prompt = `Sen kıdemli bir sinema eleştirmeni ve dizi analistisin. Aşağıdaki dizinin DNA'sını analiz et.

${DNA_ANCHORS}

${DNA_TAG_RULES}

${SERIES_FEW_SHOT}

ŞİMDİ ANALİZ EDİLECEK DİZİ:
${tmdbContext}${symbolicBlock}
${userSignalBlock}
SADECE TEK SATIR GEÇERLİ JSON döndür (başka açıklama ekleme):
{
  "pacing": <0-10, çıpaları kullan>,
  "mood": <0-10, çıpaları kullan>,
  "complexity": <0-10, çıpaları kullan>,
  "visuality": <0-10, çıpaları kullan>,
  "atmosphere": [<0-3 özgün etiket; emin değilsen boş bırak>],
  "themes": [<0-3 özgün etiket; emin değilsen boş bırak>],
  "cinematography": [<0-3 özgün etiket; emin değilsen boş bırak>],
  "dialogueDensity": <0-10, opsiyonel — diyalog yoğunluğu; emin değilsen çıkar>,
  "narrativeLinearity": <0-10, opsiyonel — 1=Memento gibi doğrusal olmayan, 10=tamamen kronolojik; emin değilsen çıkar>,
  "emotionalIntensity": <0-10, opsiyonel — duygusal yoğunluk ve enerji; emin değilsen çıkar>,
  "realismLevel": <0-10, opsiyonel — 1=sürreal/fantastik, 10=tam naturalist; emin değilsen çıkar>
}
HATIRLA: Ortalama dizi için tüm sayısal eksenler 4-6 arası. 8+ sadece gerçekten ekstrem yapımlar için. Yaygın etiketler ("Drama", "Gerilim") YAZMA. Markdown, code block veya açıklama EKLEMME. Yeni 4 eksen opsiyonel — sadece emin olduğunda ekle.`;

  try {
    const rawText = await callGeminiJson(geminiKey, prompt, 1400);

    let dna = parseGeminiJSON<SeriesDNA>(rawText);

    // İlk yanıt parse edilemezse daha kısa ve katı bir ikinci deneme yap.
    if (!dna) {
      const retryPrompt = `Analyze this series and return ONLY valid JSON with this exact shape:
{"pacing":0,"mood":0,"complexity":0,"visuality":0,"atmosphere":[""],"themes":[""],"cinematography":[""]}
Series title: "${title}"`;
      const retryRaw = await callGeminiJson(geminiKey, retryPrompt, 256);
      dna = parseGeminiJSON<SeriesDNA>(retryRaw);
    }

    if (!dna) throw new Error("JSON parse başarısız");

    // Güvenli aralıklar
    dna.pacing = Math.max(0, Math.min(10, dna.pacing ?? 5));
    dna.mood = Math.max(0, Math.min(10, dna.mood ?? 5));
    dna.complexity = Math.max(0, Math.min(10, dna.complexity ?? 5));
    dna.visuality = Math.max(0, Math.min(10, dna.visuality ?? 5));
    dna.atmosphere = Array.isArray(dna.atmosphere) ? dna.atmosphere.slice(0, 3) : [];
    dna.themes = Array.isArray(dna.themes) ? dna.themes.slice(0, 3) : [];
    dna.cinematography = Array.isArray(dna.cinematography) ? dna.cinematography.slice(0, 3) : [];
    // Wave 7: opsiyonel extended axis — var ise sınırla, yoksa undefined bırak
    if (typeof dna.dialogueDensity === "number") dna.dialogueDensity = Math.max(0, Math.min(10, dna.dialogueDensity));
    else dna.dialogueDensity = undefined;
    if (typeof dna.narrativeLinearity === "number") dna.narrativeLinearity = Math.max(0, Math.min(10, dna.narrativeLinearity));
    else dna.narrativeLinearity = undefined;
    if (typeof dna.emotionalIntensity === "number") dna.emotionalIntensity = Math.max(0, Math.min(10, dna.emotionalIntensity));
    else dna.emotionalIntensity = undefined;
    if (typeof dna.realismLevel === "number") dna.realismLevel = Math.max(0, Math.min(10, dna.realismLevel));
    else dna.realismLevel = undefined;

    // ── FAZ 2-C5: DNA doğrulaması ──────────────────────────────────────────────
    // Validator hata fırlatırsa orijinal DNA ile devam et (fire-and-survive).
    try {
      const validationCtx: DnaValidationContext = {
        title,
        genres: validationCtxGenres,
        year: validationCtxYear,
        voteAverage: validationCtxVoteAverage,
      };

      const validation = validateSeriesDna(dna, validationCtx);

      if (validation.outlier) {
        // İhlal edilen kuralları loga yaz
        console.log(
          `[DNA-VALIDATOR] Dizi outlier DNA tespit edildi — "${title}":`,
          validation.warnings
        );

        // İhlalleri Gemini'ye ileterek tek seferlik düzeltme denemesi
        const correctionHints = validation.warnings
          .map((w) => `- ${w}`)
          .join("\n");
        const correctionPrompt = `${prompt}

DÜZELTME NOTU (bir önceki yanıtın ihlal ettiği kurallar — lütfen bu sefer uyu):
${correctionHints}
Örnek: "Sitcom/çocuk dizisine 7'den yüksek complexity vermeyin", "Belgesel'e 8'den yüksek pacing vermeyin".
TEKRAR: Yalnızca geçerli JSON döndür.`;

        try {
          const retryRaw = await callGeminiJson(geminiKey, correctionPrompt, 1400);
          const retryDna = parseGeminiJSON<SeriesDNA>(retryRaw);

          if (retryDna) {
            // Retry DNA'sını da güvenli aralıklara al
            retryDna.pacing = Math.max(0, Math.min(10, retryDna.pacing ?? 5));
            retryDna.mood = Math.max(0, Math.min(10, retryDna.mood ?? 5));
            retryDna.complexity = Math.max(0, Math.min(10, retryDna.complexity ?? 5));
            retryDna.visuality = Math.max(0, Math.min(10, retryDna.visuality ?? 5));
            retryDna.atmosphere = Array.isArray(retryDna.atmosphere)
              ? retryDna.atmosphere.slice(0, 3)
              : [];
            retryDna.themes = Array.isArray(retryDna.themes)
              ? retryDna.themes.slice(0, 3)
              : [];
            retryDna.cinematography = Array.isArray(retryDna.cinematography)
              ? retryDna.cinematography.slice(0, 3)
              : [];
            // Wave 7: retry DNA opsiyonel extended axis
            if (typeof retryDna.dialogueDensity === "number") retryDna.dialogueDensity = Math.max(0, Math.min(10, retryDna.dialogueDensity));
            else retryDna.dialogueDensity = undefined;
            if (typeof retryDna.narrativeLinearity === "number") retryDna.narrativeLinearity = Math.max(0, Math.min(10, retryDna.narrativeLinearity));
            else retryDna.narrativeLinearity = undefined;
            if (typeof retryDna.emotionalIntensity === "number") retryDna.emotionalIntensity = Math.max(0, Math.min(10, retryDna.emotionalIntensity));
            else retryDna.emotionalIntensity = undefined;
            if (typeof retryDna.realismLevel === "number") retryDna.realismLevel = Math.max(0, Math.min(10, retryDna.realismLevel));
            else retryDna.realismLevel = undefined;

            // Retry sonucunu da doğrula — hâlâ outlier olsa bile kabul et
            const retryValidation = validateSeriesDna(retryDna, validationCtx);
            if (retryValidation.outlier) {
              console.log(
                `[DNA-VALIDATOR] Dizi retry sonrası da outlier — "${title}", kabul ediliyor:`,
                retryValidation.warnings
              );
            } else {
              console.log(
                `[DNA-VALIDATOR] Dizi retry başarılı — "${title}" düzeltildi.`
              );
            }

            await persistCanonicalTags("series", tmdbId, retryDna).catch(() => {});
            return NextResponse.json({ dna: retryDna });
          }
        } catch (retryErr) {
          // Retry başarısız olursa orijinal DNA ile devam et
          console.warn(
            `[DNA-VALIDATOR] Dizi retry Gemini hatası — "${title}", orijinal DNA kullanılıyor:`,
            retryErr instanceof Error ? retryErr.message : retryErr
          );
        }
      } else {
        // Geçerli DNA — telemetri logu
        console.log(`[DNA-VALIDATOR] Dizi DNA geçerli — "${title}".`);
      }
    } catch (validatorErr) {
      // Validator kendisi çöktüyse sessizce devam et
      console.warn(
        `[DNA-VALIDATOR] Dizi validator hatası — "${title}", orijinal DNA kullanılıyor:`,
        validatorErr instanceof Error ? validatorErr.message : validatorErr
      );
    }
    // ── FAZ 2-C5 sonu ─────────────────────────────────────────────────────────

    // ── 2026-05 — Anahtar kelime mimarisi: kanonik tag persist (best-effort) ──
    await persistCanonicalTags("series", tmdbId, dna).catch(() => {});

    return NextResponse.json({ dna });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/series/analyze-dna] Hata:", message);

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
