/**
 * AI router — task config + quota fallback chain.
 *
 * Fallback priority:
 *   1. Gemini (primary)
 *   2. Anthropic Haiku (TODO — requires @anthropic-ai/sdk)
 *   3. Cold-start seed defaults (static, always available)
 *
 * Router response includes an optional `source` field so callers can
 * detect which path was taken. Existing callsites that don't use `source`
 * are unaffected.
 */

type GeminiModel = "flash" | "flash-lite";

export type AiTask =
  | "dna-analysis"
  | "dna-batch"
  | "discover-seed"
  | "music-recommend"
  | "vibe-summary"
  | "outlier-validate";

/** Which backend served the response. Optional — legacy callsites will receive undefined. */
export type AiSource = "ai" | "haiku-fallback" | "cold-start-fallback";

export interface AiConfig {
  model: GeminiModel;
  temperature: number;
  maxOutputTokens: number;
  jsonMode: boolean;
  /** Number of retries inside callGemini (default 2). */
  maxRetries: number;
  /** Human label for telemetry/logging. */
  taskLabel: string;
}

const CONFIGS: Record<AiTask, AiConfig> = {
  "dna-analysis": {
    model: "flash-lite",
    temperature: 0.0,
    maxOutputTokens: 1400,
    jsonMode: true,
    maxRetries: 2,
    taskLabel: "dna-analysis",
  },
  "dna-batch": {
    model: "flash",
    temperature: 0.0,
    maxOutputTokens: 8192,
    jsonMode: true,
    maxRetries: 2,
    taskLabel: "dna-batch",
  },
  "discover-seed": {
    model: "flash",
    temperature: 0.85,
    maxOutputTokens: 8192,
    jsonMode: true,
    maxRetries: 3,
    taskLabel: "discover-seed",
  },
  "music-recommend": {
    model: "flash-lite",
    temperature: 0.7,
    maxOutputTokens: 1400,
    jsonMode: true,
    maxRetries: 3,
    taskLabel: "music-recommend",
  },
  "vibe-summary": {
    model: "flash-lite",
    temperature: 0.4,
    maxOutputTokens: 512,
    jsonMode: true,
    maxRetries: 2,
    taskLabel: "vibe-summary",
  },
  "outlier-validate": {
    model: "flash",
    temperature: 0.4,
    maxOutputTokens: 800,
    jsonMode: true,
    maxRetries: 1,
    taskLabel: "outlier-validate",
  },
};

/** Get the AI config for a task. Caller passes this directly to callGemini options. */
export function aiConfig(task: AiTask): AiConfig {
  return CONFIGS[task];
}

/** Override single fields for a task (rare — use sparingly). */
export function aiConfigWith(task: AiTask, overrides: Partial<AiConfig>): AiConfig {
  return { ...CONFIGS[task], ...overrides };
}

// ── Quota + Circuit fallback chain ────────────────────────────────────────────

export interface FallbackResult<T> {
  data: T;
  source: AiSource;
}

/**
 * Wraps an AI call with quota check and fallback chain.
 *
 * Usage:
 *   const { data, source } = await withAiFallback(userId, "movies", async () => {
 *     return await callGemini(key, prompt, cfg);
 *   }, 12);
 *
 * @param userId     - User ID for per-user quota check
 * @param scope      - Content scope for cold-start fallback pool
 * @param fn         - Primary AI call (Gemini)
 * @param limit      - Number of items to return from fallback pool
 */
export async function withAiFallback<T>(
  userId: string,
  scope: "movies" | "series" | "music" | "books",
  fn: () => Promise<T>,
  limit: number = 12
): Promise<FallbackResult<T | ReturnType<typeof import("../recommender/coldStartFallback").getColdStartFallback>>> {
  const { checkAndIncrementQuota } = await import("@/lib/quota/perUser");
  const { isOpen } = await import("@/lib/external/circuitBreaker");

  // Check per-user quota and Gemini circuit state
  const quota = await checkAndIncrementQuota(userId);
  const geminiCircuitOpen = isOpen("gemini");

  if (!quota.allowed || geminiCircuitOpen) {
    const reason = !quota.allowed ? "quota-exceeded" : "circuit-open";
    console.warn(`[aiRouter] Gemini unavailable (${reason}) for user ${userId} — entering fallback chain`);

    // Step A: Anthropic Haiku fallback
    // TODO: Anthropic Haiku fallback - requires @anthropic-ai/sdk install
    // if (process.env.ANTHROPIC_API_KEY) { ... }

    // Step B: Cold-start seed defaults
    const { getColdStartFallback } = await import("@/lib/recommender/coldStartFallback");
    const fallbackData = getColdStartFallback(scope, limit);
    return { data: fallbackData as never, source: "cold-start-fallback" };
  }

  // Primary path: Gemini
  try {
    const result = await fn();
    return { data: result as never, source: "ai" };
  } catch (err) {
    console.warn("[aiRouter] Gemini call failed — falling back to cold-start", err);

    // TODO: Anthropic Haiku fallback - requires @anthropic-ai/sdk install

    const { getColdStartFallback } = await import("@/lib/recommender/coldStartFallback");
    const fallbackData = getColdStartFallback(scope, limit);
    return { data: fallbackData as never, source: "cold-start-fallback" };
  }
}
