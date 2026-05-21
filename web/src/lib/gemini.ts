/**
 * Gemini utility — gemini-2.5-flash-lite (hızlı, ücretsiz, thinking yok)
 * Vercel Hobby plan max 60s timeout ile uyumlu.
 *
 * FAZ 1.9: Jitter (±25%) + in-memory circuit breaker.
 * - Pencere: son 60sn
 * - Threshold: %30 5xx oranı (min 5 örnek)
 * - Cool-down: 60sn, sonra otomatik downgrade (flash-lite → flash)
 */

type GeminiModel = "flash" | "flash-lite";

// 2.5-flash-lite: çok hızlı, thinking yok, ücretsiz tier ile uyumlu
const MODEL_MAP: Record<GeminiModel, string> = {
  "flash-lite": "gemini-2.5-flash-lite",
  "flash": "gemini-2.5-flash",
};

interface GeminiOptions {
  temperature?: number;
  maxOutputTokens?: number;
  /** Kaç kez retry yapılacak (default: 2) */
  maxRetries?: number;
  /** Model seçimi (default: "flash-lite") */
  model?: GeminiModel;
  /**
   * Thinking token bütçesi. Gemini 2.5 Flash varsayılan olarak thinking ile gelir;
   * thinkingBudget tokens, maxOutputTokens'tan tüketilir → cevap boş kalabilir.
   *
   * Değerler:
   *  -  0 → thinking devre dışı (Flash için önerilen, lite için no-op)
   *  - >0 → spesifik thinking bütçesi
   *  - undefined → modelin varsayılanı (Flash için ~thinkingBudget bilinmez)
   */
  thinkingBudget?: number;
  /** true → responseMimeType: "application/json" ekler */
  jsonMode?: boolean;
}

// ─── Circuit Breaker State (module-level, in-memory) ──────────────────────
const FAILURE_WINDOW_MS = 60_000;
const FAILURE_THRESHOLD = 0.3;
const COOLDOWN_MS = 60_000;
const MIN_SAMPLES = 5;

interface OutcomeRecord {
  ts: number;
  ok: boolean;
}

const modelOutcomes = new Map<string, OutcomeRecord[]>();
const modelCooldownUntil = new Map<string, number>();

function recordOutcome(modelId: string, ok: boolean): void {
  const now = Date.now();
  const arr = modelOutcomes.get(modelId) || [];
  arr.push({ ts: now, ok });
  // Pencere dışını temizle
  while (arr.length > 0 && now - arr[0].ts > FAILURE_WINDOW_MS) arr.shift();
  modelOutcomes.set(modelId, arr);

  if (arr.length >= MIN_SAMPLES) {
    const failures = arr.filter((a) => !a.ok).length;
    const rate = failures / arr.length;
    if (rate >= FAILURE_THRESHOLD) {
      modelCooldownUntil.set(modelId, now + COOLDOWN_MS);
      console.warn(
        `[Gemini] CIRCUIT OPEN for ${modelId} — ${failures}/${arr.length} failed (${(rate * 100).toFixed(0)}%), cooldown ${COOLDOWN_MS / 1000}s`
      );
      // Cooldown başlatınca pencereyi sıfırla, yeni pencere yeni davranış görsün
      modelOutcomes.set(modelId, []);
    }
  }
}

function isInCooldown(modelId: string): boolean {
  const until = modelCooldownUntil.get(modelId);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(modelId);
    return false;
  }
  return true;
}

/** Exponential backoff with ±25% jitter */
function jitterWait(attempt: number, base = 2000): number {
  const exp = base * Math.pow(2, attempt);
  const jitter = 1 + (Math.random() * 0.5 - 0.25); // ±%25
  return Math.round(Math.max(500, Math.min(15000, exp * jitter)));
}

export async function callGemini(
  apiKey: string,
  prompt: string,
  options: GeminiOptions = {}
): Promise<string> {
  const {
    temperature = 0.5,
    maxOutputTokens = 4096,
    maxRetries = 2,
    model = "flash-lite",
    jsonMode = false,
  } = options;

  // Flash → varsayılan olarak thinking KAPALI (token erimesin).
  // Çağıran açıkça thinkingBudget veriyorsa onu kullan.
  // Lite zaten thinking yapmaz → API alanı eklemiyoruz.
  const thinkingBudget: number | undefined =
    typeof options.thinkingBudget === "number"
      ? options.thinkingBudget
      : model === "flash"
        ? 0
        : undefined;

  const modelId = MODEL_MAP[model];

  // Circuit breaker: model cool-down'da ise otomatik downgrade
  if (isInCooldown(modelId)) {
    if (model === "flash-lite") {
      console.warn(`[Gemini] ${modelId} circuit OPEN → flash'a downgrade`);
      return callGemini(apiKey, prompt, { ...options, model: "flash" });
    }
    // flash de cool-down'daysa hata ver — kullanıcı gracefully handle eder
    throw new Error(`GEMINI_CIRCUIT_OPEN:${modelId}`);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;

  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens,
    ...(jsonMode ? { responseMimeType: "application/json" } : {}),
    // Flash thinking token erimesini engellemek için thinkingConfig
    ...(typeof thinkingBudget === "number"
      ? { thinkingConfig: { thinkingBudget } }
      : {}),
  };

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig,
  });

  // Vercel Pro / Premium: 60s limit → her attempt max 30s
  const FETCH_TIMEOUT = 30000;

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
      recordOutcome(modelId, false);
      if (attempt < maxRetries) {
        await sleep(jitterWait(attempt));
        continue;
      }
      throw new Error("GEMINI_NETWORK_ERROR");
    }

    if (res.ok) {
      const data = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const finishReason: string = data?.candidates?.[0]?.finishReason || "";
      if (text.trim()) {
        recordOutcome(modelId, true);
        return text;
      }
      recordOutcome(modelId, false);

      // finishReason "MAX_TOKENS" → thinking veya cevap tokenleri tükendi.
      // Flash modelinde thinking varsayılan açık olduğundan sık karşılaşılır.
      // Bir kez retry hakkı varsa thinking'i kapatıp tekrar dene.
      if (finishReason === "MAX_TOKENS") {
        if (attempt < maxRetries && thinkingBudget !== 0) {
          console.warn(`[Gemini/${modelId}] MAX_TOKENS — thinking kapatılarak retry`);
          return callGemini(apiKey, prompt, {
            ...options,
            thinkingBudget: 0,
            maxRetries: maxRetries - attempt - 1,
          });
        }
        throw new Error(`GEMINI_MAX_TOKENS:${modelId}`);
      }
      throw new Error("GEMINI_EMPTY_RESPONSE");
    }

    const errData = await res.json().catch(() => ({}));
    const status = res.status;
    const errMsg: string = errData?.error?.message || "";

    // 503 — geçici yük, retry yap
    if (status === 503) {
      console.warn(`[Gemini/${modelId}] 503 (attempt ${attempt}/${maxRetries})`);
      recordOutcome(modelId, false);
      if (attempt < maxRetries) {
        await sleep(jitterWait(attempt));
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
      const baseMs = Math.min(parseInt(retryAfter) * 1000 + 500, 15000);
      // Add ±25% jitter to retryAfter to avoid thundering herd
      const waitMs = Math.round(baseMs * (1 + (Math.random() * 0.5 - 0.25)));
      console.warn(`[Gemini/${modelId}] 429 rate limit — ${(waitMs / 1000).toFixed(1)}s bekleniyor`);
      recordOutcome(modelId, false);
      if (attempt < maxRetries) {
        await sleep(waitMs);
        continue;
      }
      throw new Error(`RATE_LIMIT:${retryAfter}`);
    }

    // Kota doldu
    if (errMsg.includes("limit: 0") || errMsg.includes("QUOTA") || errMsg.includes("quota")) {
      recordOutcome(modelId, false);
      throw new Error("QUOTA_EXHAUSTED");
    }

    // Model bulunamadı → flash-lite denendi, flash ile retry
    if (status === 404 && model === "flash-lite") {
      console.warn(`[Gemini] ${modelId} bulunamadı, gemini-2.5-flash deneniyor...`);
      return callGemini(apiKey, prompt, { ...options, model: "flash", maxRetries: 1 });
    }

    // Diğer kalıcı hatalar
    recordOutcome(modelId, false);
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

/** Test/debug için circuit breaker durumunu sıfırla. */
export function resetGeminiCircuit(): void {
  modelOutcomes.clear();
  modelCooldownUntil.clear();
}

/** Circuit breaker durumunu raporla (admin/telemetri için). */
export function getGeminiCircuitStatus(): Record<string, { failureRate: number; cooldownUntil: number | null }> {
  const out: Record<string, { failureRate: number; cooldownUntil: number | null }> = {};
  for (const [modelId, arr] of modelOutcomes.entries()) {
    const failures = arr.filter((a) => !a.ok).length;
    out[modelId] = {
      failureRate: arr.length > 0 ? failures / arr.length : 0,
      cooldownUntil: modelCooldownUntil.get(modelId) || null,
    };
  }
  return out;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
