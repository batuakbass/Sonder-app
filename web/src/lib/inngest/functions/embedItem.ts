/**
 * FAZ 5.1 — Embed item worker.
 *
 * Bir item için (movie/series/music/book/person) embedding metnini hazırlar,
 * Gemini text-embedding-004 çağırır, pgvector'a yazar.
 *
 * Event: embed.item.requested
 * Payload: { scope, extId, text? }
 *
 * text yoksa: scope'a göre Supabase'den item çekilir, buildXEmbedText ile metin
 * türetilir.
 */

import { inngest } from "../client";
import type { EmbedItemPayload } from "../types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { embedText } from "@/lib/ai/embed";
import { upsertEmbedding } from "@/lib/cache/embeddings";
import {
  buildMovieEmbedText,
  buildSeriesEmbedText,
  buildMusicEmbedText,
  buildBookEmbedText,
  buildPersonEmbedText,
  type MovieEmbedInput,
  type SeriesEmbedInput,
  type MusicEmbedInput,
  type BookEmbedInput,
  type PersonEmbedInput,
} from "@/lib/recommender/embedTextBuilder";

async function loadTextForScope(
  scope: EmbedItemPayload["scope"],
  extId: string,
): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;

  if (scope === "movie" || scope === "series") {
    // Önce dna_profiles cache, sonra TMDB fallback
    const { data: dnaRow } = await sb
      .from("dna_profiles")
      .select("dna")
      .eq("media_type", scope)
      .eq("external_id", extId)
      .maybeSingle();

    // TMDB meta için en azından başlık lazım — movies/series tablosundan oku (herhangi bir kullanıcının)
    const tableName = scope === "movie" ? "movies" : "series";
    const { data: itemRow } = await sb
      .from(tableName)
      .select("title, year, overview, poster_url")
      .eq(scope === "movie" ? "tmdb_id" : "tmdb_id", Number(extId))
      .limit(1)
      .maybeSingle();

    if (!itemRow) return null;

    const dna = (dnaRow?.dna ?? null) as MovieEmbedInput["dna"] | null;
    const baseInput = {
      title: itemRow.title as string,
      year: itemRow.year as number | undefined,
      overview: itemRow.overview as string | undefined,
      dna: dna ?? undefined,
    };
    return scope === "movie"
      ? buildMovieEmbedText(baseInput as MovieEmbedInput)
      : buildSeriesEmbedText(baseInput as SeriesEmbedInput);
  }

  if (scope === "music") {
    // Music için basit: ext_id = `dz-${deezerId}` veya spotifyId. Şimdilik
    // music_tracks gibi merkezi tablo yok; meta yetersiz — sadece bilinen alanlarla üret.
    // Caller payload.text ile zenginleştirilmiş metin gönderebilir.
    return null;
  }

  if (scope === "book") {
    const { data: bookRow } = await sb
      .from("books")
      .select("title, author, year, description, subjects, dna")
      .eq("external_id", extId)
      .limit(1)
      .maybeSingle();
    if (!bookRow) return null;
    return buildBookEmbedText({
      title: bookRow.title as string,
      author: bookRow.author as string | undefined,
      year: bookRow.year as number | undefined,
      description: bookRow.description as string | undefined,
      subjects: bookRow.subjects as string[] | undefined,
      dna: bookRow.dna as BookEmbedInput["dna"],
    });
  }

  if (scope === "person") {
    const [type, ...rest] = extId.split(":");
    const personExtId = rest.join(":");
    if (!type || !personExtId) return null;
    const { data: pRow } = await sb
      .from("person_signatures")
      .select("name, person_type, signature, works")
      .eq("person_type", type)
      .eq("ext_id", personExtId)
      .maybeSingle();
    if (!pRow) return null;
    return buildPersonEmbedText({
      name: pRow.name as string,
      type: pRow.person_type as PersonEmbedInput["type"],
      signature: pRow.signature as PersonEmbedInput["signature"],
      works: pRow.works as PersonEmbedInput["works"],
    });
  }

  return null;
}

export const embedItemFn = inngest.createFunction(
  {
    id: "embed-item",
    retries: 1,
    concurrency: { limit: 10 },
    triggers: [{ event: "embed.item.requested" }],
  },
  async ({ event, step }) => {
    const { scope, extId, text } = event.data as EmbedItemPayload;

    const finalText = await step.run("resolve-text", async () => {
      if (text && text.trim()) return text;
      const built = await loadTextForScope(scope, extId);
      return built;
    });

    if (!finalText) {
      console.warn("[embed-item] no text", { scope, extId });
      return { ok: false, reason: "no_text" };
    }

    const embedding = await step.run("call-embed", async () => embedText(finalText));
    if (!embedding) {
      return { ok: false, reason: "embed_failed" };
    }

    const saved = await step.run("upsert-embedding", async () =>
      upsertEmbedding({
        scope,
        extId,
        embedding,
        textUsed: finalText.slice(0, 500),
      }),
    );

    return { ok: saved, dim: embedding.length };
  },
);

/**
 * MusicEmbedInput inputs for callers (helper re-export — caller'lar
 * Spotify metasından zengin metin üretip event.text ile geçebilirsin).
 */
export type { MusicEmbedInput };
export { buildMusicEmbedText };
