type GeminiModel = "flash" | "flash-lite";

export type AiTask =
  | "dna-analysis"
  | "dna-batch"
  | "discover-seed"
  | "music-recommend"
  | "vibe-summary"
  | "outlier-validate";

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
