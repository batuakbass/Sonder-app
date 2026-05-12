/**
 * Gemini utility — gemini-2.0-flash-lite (hızlı, ücretsiz, thinking yok)
 * Vercel Hobby plan max 60s timeout ile uyumlu.
 */

type GeminiModel = "flash" | "flash-lite";

// 2.0-flash-lite: çok hızlı, thinking yok, ücretsiz tier ile uyumlu
// 2.5-flash fallback olarak kullanılıyor ama Vercel'de timeout problemi yaratabiliyor
const MODEL_MAP: Record<GeminiModel, string> = {
  "flash-lite": "gemini-2.0-flash-lite",
  "flash": "gemini-2.0-flash",
};

interface GeminiOptions {
  temperature?: number;
  maxOutputTokens?: number;
  /** Kaç kez retry yapılacak (default: 2) */
  maxRetries?: number;
  /** Model seçimi (default: "flash-lite") */
  model?: GeminiModel;
  /** Eski compat — artık kullanılmıyor */
  thinkingBudget?: number;
  /** true → responseMimeType: "application/json" ekler */
  jsonMode?: boolean;
}

export async function callGemini(
  apiKey: string,
  prompt: string,
  options: GeminiOptions = {}
): Promise<string> {
  const {
    temperature = 0.5,
    maxOutputTokens = 2048,
    maxRetries = 2,
    model = "flash-lite",
    jsonMode = false,
  } = options;

  // thinkingBudget artık kullanılmıyor — compat için kabul edilip ignore ediliyor
  void options.thinkingBudget;

  const modelId = MODEL_MAP[model];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;

  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens,
    ...(jsonMode ? { responseMimeType: "application/json" } : {}),
  };

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig,
  });

  // Vercel Hobby: 60s limit → her attempt max 15s, 3 retry ile toplam ~45s + beklemeler
  const WAIT_TIMES = [2000, 4000, 8000];
  const FETCH_TIMEOUT = 15000; // 15 saniye per attempt

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      });
    } catch {
      if (attempt < maxRetries) {
        await sleep(WAIT_TIMES[Math.min(attempt, WAIT_TIMES.length - 1)]);
        continue;
      }
      throw new Error("GEMINI_NETWORK_ERROR");
    }

    if (res.ok) {
      const data = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (text.trim()) return text;
      throw new Error("GEMINI_EMPTY_RESPONSE");
    }

    const errData = await res.json().catch(() => ({}));
    const status = res.status;
    const errMsg: string = errData?.error?.message || "";

    // 503 — geçici yük, retry yap
    if (status === 503) {
      console.warn(`[Gemini/${modelId}] 503 (attempt ${attempt}/${maxRetries})`);
      if (attempt < maxRetries) {
        await sleep(WAIT_TIMES[Math.min(attempt, WAIT_TIMES.length - 1)]);
        continue;
      }
      throw new Error("GEMINI_503_EXHAUSTED");
    }

    // 429 — rate limit
    if (status === 429) {
      const retryAfter =
        errData?.error?.details
          ?.find((d: Record<string, unknown>) =>
            d["@type"]?.toString().includes("RetryInfo")
          )
          ?.retryDelay?.replace("s", "") || "10";
      const waitMs = Math.min(parseInt(retryAfter) * 1000 + 500, 15000);
      console.warn(`[Gemini/${modelId}] 429 rate limit — ${waitMs / 1000}s bekleniyor`);
      if (attempt < maxRetries) {
        await sleep(waitMs);
        continue;
      }
      throw new Error(`RATE_LIMIT:${retryAfter}`);
    }

    // Kota doldu
    if (errMsg.includes("limit: 0") || errMsg.includes("QUOTA") || errMsg.includes("quota")) {
      throw new Error("QUOTA_EXHAUSTED");
    }

    // Model bulunamadı → flash-lite denendi, flash ile retry
    if (status === 404 && model === "flash-lite") {
      console.warn(`[Gemini] ${modelId} bulunamadı, gemini-2.5-flash deneniyor...`);
      return callGemini(apiKey, prompt, { ...options, model: "flash" });
    }

    // Diğer kalıcı hatalar
    throw new Error(`GEMINI_${status}: ${errMsg.slice(0, 100)}`);
  }

  throw new Error("GEMINI_MAX_RETRIES");
}

/** JSON parse — direct, markdown code block, array ve object destekler */
export function parseGeminiJSON<T>(text: string): T | null {
  const s = text.trim();

  // 1. Doğrudan parse (responseMimeType: application/json ile gelen temiz JSON)
  try { return JSON.parse(s) as T; } catch { /* devam */ }

  // 2. ```json ... ``` veya ``` ... ``` code block
  try {
    const m = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (m) return JSON.parse(m[1]) as T;
  } catch { /* devam */ }

  // 3. JSON array [ ... ]
  try {
    const m = s.match(/(\[[\s\S]*\])/);
    if (m) return JSON.parse(m[1]) as T;
  } catch { /* devam */ }

  // 4. JSON object { ... }
  try {
    const m = s.match(/(\{[\s\S]*\})/);
    if (m) return JSON.parse(m[1]) as T;
  } catch { /* devam */ }

  return null;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
