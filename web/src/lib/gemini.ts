/**
 * Gemini utility — TEK model: gemini-2.5-flash
 *   "flash"      → thinking açık (thinking budget ile sınırlandırılabilir)
 *   "flash-lite" → aynı model, thinking kapalı (thinkingBudget: 0) — düşük maliyet
 *
 * Not: gemini-2.5-flash-lite bu API key için mevcut değil.
 * Thinking kapatmak için thinkingBudget: 0 kullanılıyor.
 */

type GeminiModel = "flash" | "flash-lite";

const MODEL_ID = "gemini-2.5-flash";

interface GeminiOptions {
  temperature?: number;
  maxOutputTokens?: number;
  /** Kaç kez retry yapılacak (default: 3) */
  maxRetries?: number;
  /** Model seçimi (default: "flash-lite") */
  model?: GeminiModel;
  /** Thinking token bütçesi. 0 = kapalı. Sadece "flash" modelde anlamlı. */
  thinkingBudget?: number;
  /** true → responseMimeType: "application/json" ekler, temiz JSON döner */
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
    maxRetries = 3,
    model = "flash-lite",
    thinkingBudget,
    jsonMode = false,
  } = options;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_ID}:generateContent?key=${apiKey}`;

  // thinkingConfig bu API key'de reddediliyor — kullanma
  void model; void thinkingBudget;
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens,
    ...(jsonMode ? { responseMimeType: "application/json" } : {}),
  };

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig,
  });

  // Bekleme süreleri: 4s, 12s, 25s
  const WAIT_TIMES = [4000, 12000, 25000];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(30000),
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
      console.warn(`[Gemini/${MODEL_ID}] 503 (attempt ${attempt}/${maxRetries})`);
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
          ?.retryDelay?.replace("s", "") || "15";
      const waitMs = Math.min(parseInt(retryAfter) * 1000 + 1000, 20000);
      console.warn(`[Gemini/${MODEL_ID}] 429 rate limit — ${waitMs / 1000}s bekleniyor`);
      if (attempt < maxRetries) {
        await sleep(waitMs);
        continue;
      }
      throw new Error(`RATE_LIMIT:${retryAfter}`);
    }

    // Kota doldu
    if (errMsg.includes("limit: 0") || errMsg.includes("QUOTA")) {
      throw new Error("QUOTA_EXHAUSTED");
    }

    // 404 veya diğer kalıcı hatalar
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
