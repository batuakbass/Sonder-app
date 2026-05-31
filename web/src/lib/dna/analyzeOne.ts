/**
 * Tek-eser DNA analizi — TEK KAYNAK.
 *
 * Daha önce neredeyse birebir aynı mantık iki route'ta kopyalanmıştı:
 *   - api/movies/analyze-dna/route.ts
 *   - api/series/analyze-dna/route.ts
 *
 * Bu modül o güçlü yolu (TMDB bağlamı + symbolic anchor + kullanıcı sinyali +
 * çıpalı prompt + validator + outlier düzeltme retry + kanonik tag persist)
 * tek fonksiyonda toplar. Hem route'lar hem de admin "Tümünü Analiz Et" senkron
 * endpoint'i bunu çağırır → bireysel buton ile toplu analiz AYNI kalitede olur.
 *
 * Persistans (movies/series tablosu, dna_profiles cache) ÇAĞIRANA aittir.
 */

import { parseGeminiJSON } from "@/lib/gemini";
import {
  DNA_ANCHORS,
  DNA_TAG_RULES,
  MOVIES_FEW_SHOT,
  SERIES_FEW_SHOT,
} from "@/lib/prompts/dna/calibration";
import { getMovieKeywords, getSeriesKeywords } from "@/lib/external/tmdb";
import {
  extractMovieSymbolic,
  extractSeriesSymbolic,
  formatSymbolicBlock,
} from "@/lib/recommender/symbolicFeatures";
import {
  validateMovieDna,
  validateSeriesDna,
  type DnaValidationContext,
} from "@/lib/recommender/dnaValidator";
import { persistCanonicalTags } from "@/lib/recommender/canonicalTagPersist";

const TMDB_BASE = "https://api.themoviedb.org/3";
const GEMINI_MODEL_PRIMARY = "gemini-2.5-flash-lite";
const GEMINI_MODEL_FALLBACK = "gemini-2.5-flash";

export type DnaScope = "movie" | "series";

export interface AnalyzeOneInput {
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

/** MovieDNA ve SeriesDNA ile yapısal olarak uyumlu ortak çıktı. */
export interface AnalyzedDna {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
  atmosphere: string[];
  themes: string[];
  cinematography: string[];
  dialogueDensity?: number;
  narrativeLinearity?: number;
  emotionalIntensity?: number;
  realismLevel?: number;
}

// ── Gemini çağrısı (flash-lite primary, flash fallback, temp 0, JSON mode) ────

async function callGeminiOnce(
  model: string,
  apiKey: string,
  prompt: string,
  maxOutputTokens: number,
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.0, maxOutputTokens },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...basePayload,
      generationConfig: {
        ...basePayload.generationConfig,
        responseMimeType: "application/json",
      },
    }),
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
  const fallbackText: string =
    fallbackData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!fallbackText.trim()) throw new Error("GEMINI_EMPTY_RESPONSE");
  return fallbackText;
}

async function callGeminiJson(
  apiKey: string,
  prompt: string,
  maxOutputTokens = 640,
): Promise<string> {
  try {
    return await callGeminiOnce(GEMINI_MODEL_PRIMARY, apiKey, prompt, maxOutputTokens);
  } catch (err) {
    if (err instanceof Error && err.message === "MODEL_NOT_FOUND") {
      return await callGeminiOnce(GEMINI_MODEL_FALLBACK, apiKey, prompt, maxOutputTokens);
    }
    throw err;
  }
}

// ── TMDB detay ────────────────────────────────────────────────────────────────

async function fetchTmdbDetails(tmdbId: number, apiKey: string, scope: DnaScope) {
  const path = scope === "movie" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  const res = await fetch(
    `${TMDB_BASE}/${path}?api_key=${apiKey}&language=en-US&append_to_response=credits`,
    { next: { revalidate: 86400 } },
  );
  if (!res.ok) return null;
  return res.json();
}

// ── Güvenli aralık + sınır ────────────────────────────────────────────────────

const clamp10 = (v: number) => Math.max(0, Math.min(10, v));

function clampAnalyzedDna(d: Partial<AnalyzedDna>): AnalyzedDna {
  return {
    pacing: clamp10(d.pacing ?? 5),
    mood: clamp10(d.mood ?? 5),
    complexity: clamp10(d.complexity ?? 5),
    visuality: clamp10(d.visuality ?? 5),
    atmosphere: Array.isArray(d.atmosphere) ? d.atmosphere.slice(0, 3) : [],
    themes: Array.isArray(d.themes) ? d.themes.slice(0, 3) : [],
    cinematography: Array.isArray(d.cinematography) ? d.cinematography.slice(0, 3) : [],
    dialogueDensity: typeof d.dialogueDensity === "number" ? clamp10(d.dialogueDensity) : undefined,
    narrativeLinearity: typeof d.narrativeLinearity === "number" ? clamp10(d.narrativeLinearity) : undefined,
    emotionalIntensity: typeof d.emotionalIntensity === "number" ? clamp10(d.emotionalIntensity) : undefined,
    realismLevel: typeof d.realismLevel === "number" ? clamp10(d.realismLevel) : undefined,
  };
}

// ── Ana fonksiyon ─────────────────────────────────────────────────────────────

/**
 * Bir film/dizi için tam DNA analizi yapar ve doğrulanmış DNA döner.
 * Hard hata durumunda Error fırlatır (QUOTA_EXHAUSTED / RATE_LIMIT / GEMINI_* /
 * "GEMINI_KEY_MISSING" / "JSON parse başarısız") — çağıran HTTP'ye çevirir.
 */
export async function analyzeDnaOne(
  scope: DnaScope,
  input: AnalyzeOneInput,
): Promise<AnalyzedDna> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) throw new Error("GEMINI_KEY_MISSING");
  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;

  const { tmdbId, title, userRating, userReview, userTags, customLists } = input;
  const isMovie = scope === "movie";
  const label = isMovie ? "Film" : "Dizi";
  const labelLower = isMovie ? "film" : "dizi";

  // 1. TMDB bağlamı + symbolic anchor
  let tmdbContext = `${label}: "${title}"`;
  let symbolicBlock = "";
  let validationCtxGenres: string[] = [];
  let validationCtxYear: number | undefined;
  let validationCtxVoteAverage: number | undefined;

  if (tmdbKey) {
    try {
      const keywordsFn = isMovie ? getMovieKeywords : getSeriesKeywords;
      const [details, keywords] = await Promise.all([
        fetchTmdbDetails(tmdbId, tmdbKey, scope),
        keywordsFn(tmdbId).catch(() => []),
      ]);
      if (details) {
        const genreList = (details.genres as { name: string }[])?.map((g) => g.name) ?? [];
        const genres = genreList.join(", ");
        const director = (details.credits?.crew as { job: string; name: string }[])
          ?.find((c) => c.job === "Director")?.name || "";
        const overview = details.overview || "";
        const runtime = isMovie
          ? details.runtime
            ? `${details.runtime} dakika`
            : ""
          : details.episode_run_time?.[0]
            ? `${details.episode_run_time[0]} dakika/bölüm`
            : details.runtime
              ? `${details.runtime} dakika`
              : "";
        const releaseYear =
          (isMovie ? details.release_date : details.first_air_date || details.release_date)
            ?.split("-")[0] || "";

        tmdbContext = `${label}: "${title}" (${releaseYear})
Türler: ${genres}
Yönetmen: ${director}
Süre: ${runtime}
Özet: ${overview.slice(0, 400)}`;

        const symbolic = isMovie
          ? extractMovieSymbolic(details, keywords)
          : extractSeriesSymbolic(details, keywords);
        symbolicBlock = "\n" + formatSymbolicBlock(symbolic);

        validationCtxGenres = genreList;
        validationCtxYear = releaseYear ? parseInt(releaseYear, 10) : undefined;
        validationCtxVoteAverage =
          typeof details.vote_average === "number" ? details.vote_average : undefined;
      }
    } catch {
      // TMDB başarısız olsa bile yalnız başlıkla devam
    }
  }

  // 2. Kullanıcı sinyali bloğu (DNA'yı kullanıcının algısına eğer)
  const userSignalParts: string[] = [];
  if (typeof userRating === "number" && userRating > 0) {
    userSignalParts.push(
      `- Kullanıcı puanı: ${userRating}/10 (yüksek puan → atmosphere/themes alanları kullanıcının deneyimine eğilmeli)`,
    );
  }
  if (userTags && userTags.length > 0) {
    userSignalParts.push(`- Kullanıcı etiketleri: ${userTags.slice(0, 8).join(", ")}`);
  }
  if (customLists && customLists.length > 0) {
    userSignalParts.push(
      `- Kullanıcının özel listelerinde: ${customLists.slice(0, 6).join(" | ")} (bu liste isimleri kullanıcının kürasyon temalarını yansıtır)`,
    );
  }
  if (userReview && userReview.trim()) {
    userSignalParts.push(
      `- Kullanıcı yorumu (DNA atmosphere/themes alanlarını yönlendirir): "${userReview.trim().slice(0, 600)}"`,
    );
  }
  const userSignalBlock =
    userSignalParts.length > 0
      ? `\nKULLANICI SİNYALİ (bu ${labelLower}i izleyen kullanıcının kendi değerlendirmesi — DNA'yı kullanıcının nasıl algıladığına göre eğ):\n${userSignalParts.join("\n")}\n`
      : "";

  // 3. Prompt
  const fewShot = isMovie ? MOVIES_FEW_SHOT : SERIES_FEW_SHOT;
  const prompt = `Sen kıdemli bir sinema eleştirmeni ve ${labelLower} analistisin. Aşağıdaki ${labelLower}in DNA'sını analiz et.

${DNA_ANCHORS}

${DNA_TAG_RULES}

${fewShot}

ŞİMDİ ANALİZ EDİLECEK ${label.toUpperCase()}:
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
HATIRLA: Ortalama ${labelLower} için tüm sayısal eksenler 4-6 arası. 8+ sadece gerçekten ekstrem yapımlar için. Yaygın etiketler ("Drama", "Gerilim") YAZMA. Markdown, code block veya açıklama EKLEMME. Yeni 4 eksen opsiyonel — sadece emin olduğunda ekle.`;

  // 4. Gemini → parse (ilk başarısızsa katı kısa retry)
  const rawText = await callGeminiJson(geminiKey, prompt, 1400);
  let parsed = parseGeminiJSON<Partial<AnalyzedDna>>(rawText);
  if (!parsed) {
    const retryPrompt = `Analyze this ${labelLower} and return ONLY valid JSON with this exact shape:
{"pacing":0,"mood":0,"complexity":0,"visuality":0,"atmosphere":[""],"themes":[""],"cinematography":[""]}
${label} title: "${title}"`;
    const retryRaw = await callGeminiJson(geminiKey, retryPrompt, 256);
    parsed = parseGeminiJSON<Partial<AnalyzedDna>>(retryRaw);
  }
  if (!parsed) throw new Error("JSON parse başarısız");

  let dna = clampAnalyzedDna(parsed);

  // 5. Validator + outlier düzeltme (fire-and-survive)
  try {
    const validationCtx: DnaValidationContext = {
      title,
      genres: validationCtxGenres,
      year: validationCtxYear,
      voteAverage: validationCtxVoteAverage,
    };
    const validation = isMovie
      ? validateMovieDna(dna, validationCtx)
      : validateSeriesDna(dna, validationCtx);

    if (validation.outlier) {
      console.log(`[DNA-VALIDATOR] ${label} outlier DNA — "${title}":`, validation.warnings);
      const correctionHints = validation.warnings.map((w) => `- ${w}`).join("\n");
      const example = isMovie
        ? `Örnek: "Marvel filmlerine 8'den yüksek complexity vermeyin", "Aksiyon filmine 4'ten düşük visuality vermeyin".`
        : `Örnek: "Sitcom/çocuk dizisine 7'den yüksek complexity vermeyin", "Belgesel'e 8'den yüksek pacing vermeyin".`;
      const correctionPrompt = `${prompt}

DÜZELTME NOTU (bir önceki yanıtın ihlal ettiği kurallar — lütfen bu sefer uyu):
${correctionHints}
${example}
TEKRAR: Yalnızca geçerli JSON döndür.`;

      try {
        const retryRaw = await callGeminiJson(geminiKey, correctionPrompt, 1400);
        const retryParsed = parseGeminiJSON<Partial<AnalyzedDna>>(retryRaw);
        if (retryParsed) {
          const retryDna = clampAnalyzedDna(retryParsed);
          const retryValidation = isMovie
            ? validateMovieDna(retryDna, validationCtx)
            : validateSeriesDna(retryDna, validationCtx);
          if (retryValidation.outlier) {
            console.log(
              `[DNA-VALIDATOR] ${label} retry sonrası da outlier — "${title}", kabul ediliyor:`,
              retryValidation.warnings,
            );
          } else {
            console.log(`[DNA-VALIDATOR] ${label} retry başarılı — "${title}" düzeltildi.`);
          }
          dna = retryDna;
        }
      } catch (retryErr) {
        console.warn(
          `[DNA-VALIDATOR] ${label} retry Gemini hatası — "${title}", orijinal DNA kullanılıyor:`,
          retryErr instanceof Error ? retryErr.message : retryErr,
        );
      }
    } else {
      console.log(`[DNA-VALIDATOR] ${label} DNA geçerli — "${title}".`);
    }
  } catch (validatorErr) {
    console.warn(
      `[DNA-VALIDATOR] ${label} validator hatası — "${title}", orijinal DNA kullanılıyor:`,
      validatorErr instanceof Error ? validatorErr.message : validatorErr,
    );
  }

  // 6. Kanonik tag persist (best-effort)
  await persistCanonicalTags(scope, tmdbId, dna).catch(() => {});

  return dna;
}

/** analyzeDnaOne hatasını kullanıcıya dönük mesaj + HTTP statüye çevirir. */
export function dnaErrorToHttp(err: unknown): { status: number; error: string } {
  const message = err instanceof Error ? err.message : "Bilinmeyen hata";
  if (message === "GEMINI_KEY_MISSING") {
    return { status: 503, error: "GEMINI_API_KEY eksik. DNA analizi için AI servisi etkin değil." };
  }
  if (message === "QUOTA_EXHAUSTED") {
    return { status: 429, error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC)." };
  }
  if (message.includes("RATE_LIMIT")) {
    return { status: 503, error: "Yapay zeka şu an yoğun. Lütfen biraz bekleyip tekrar deneyin." };
  }
  return { status: 503, error: "DNA analizi şu an yapılamıyor. Birkaç saniye sonra tekrar deneyin." };
}
