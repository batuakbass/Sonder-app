import { z } from "zod";

// 0-10 inclusive number (with .clamp() coercion utility)
const ScoreSchema = z.number().min(0).max(10);
const TagListSchema = z.array(z.string().min(1).max(50)).max(3).default([]);

export const MovieDNASchema = z.object({
  pacing: ScoreSchema,
  mood: ScoreSchema,
  complexity: ScoreSchema,
  visuality: ScoreSchema,
  atmosphere: TagListSchema,
  themes: TagListSchema,
  cinematography: TagListSchema,
});
export type MovieDNAValidated = z.infer<typeof MovieDNASchema>;

// SeriesDNA is identical — re-export same schema as alias
export const SeriesDNASchema = MovieDNASchema;
export type SeriesDNAValidated = z.infer<typeof SeriesDNASchema>;

// Music recommendation Gemini response
export const MusicRecArtistsSchema = z.object({
  artists: z.array(z.string().min(1)).min(1).max(20),
  reason: z.string().default(""),
});
export type MusicRecArtists = z.infer<typeof MusicRecArtistsSchema>;

// Vibe analysis response (from /api/spotify/vibe-window)
export const VibeAnalysisSchema = z.object({
  summary: z.string(),
  mood: z.string(),
  genres: z.array(z.string()).default([]),
  vibe_tags: z.array(z.string()).default([]),
});
export type VibeAnalysis = z.infer<typeof VibeAnalysisSchema>;

/**
 * Helper: parse JSON text against a schema, return null on failure.
 * Caller can then retry or use partial fallback.
 */
export function safeParseJSON<T>(
  schema: z.ZodSchema<T>,
  text: string
): T | null {
  try {
    const obj = JSON.parse(text);
    const result = schema.safeParse(obj);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * Helper: validate already-parsed object, return null on failure.
 */
export function validate<T>(schema: z.ZodSchema<T>, obj: unknown): T | null {
  const result = schema.safeParse(obj);
  return result.success ? result.data : null;
}
