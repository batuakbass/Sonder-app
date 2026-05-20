/**
 * backfillCanonicalTags.ts
 *
 * Inngest function: reads all existing dna_profiles, derives canonical tags
 * via pure compute (no AI), and writes them into item_themes.
 *
 * Trigger event: "canonical.tags.backfill.requested"
 *
 * Pure compute — uses TMDB cache + symbolic heuristics only. No Gemini calls.
 */

import { inngest } from "../client";
import type { CanonicalTagsBackfillPayload } from "../types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { persistCanonicalTags } from "@/lib/recommender/canonicalTagPersist";

const CHUNK_SIZE = 10;

export const backfillCanonicalTagsFn = inngest.createFunction(
  {
    id: "backfill-canonical-tags",
    retries: 1,
    concurrency: { limit: 3 },
    triggers: [{ event: "canonical.tags.backfill.requested" }],
  },
  async ({ event, step }) => {
    const data = (event.data ?? {}) as CanonicalTagsBackfillPayload;
    const jobId = data.jobId;
    const mediaType = data.mediaType ?? "all";
    const limit = data.limit ?? 5000;
    const dryRun = data.dryRun === true;

    const mediaTypes: Array<"movie" | "series"> =
      mediaType === "all" ? ["movie", "series"] : [mediaType];

    const sb = getSupabaseAdmin();
    if (!sb) {
      console.error("[backfillCanonicalTags] Supabase admin unavailable");
      return { ok: false, error: "supabase-admin-missing" };
    }

    // Step 1: fetch todo list (profiles not yet in item_themes)
    const todo = await step.run("fetch-todo", async () => {
      // Collect already-processed (scope, ext_id) pairs
      const { data: existingThemes, error: existingErr } = await sb
        .from("item_themes")
        .select("scope, ext_id")
        .in("scope", mediaTypes);

      if (existingErr) {
        console.warn("[backfillCanonicalTags] item_themes fetch error:", existingErr.message);
      }

      const existingSet = new Set<string>(
        (existingThemes ?? []).map((r) => `${r.scope}:${r.ext_id}`)
      );

      // Fetch dna_profiles up to limit
      const { data: profiles, error: profilesErr } = await sb
        .from("dna_profiles")
        .select("external_id, media_type, dna")
        .in("media_type", mediaTypes)
        .limit(limit);

      if (profilesErr) {
        console.warn("[backfillCanonicalTags] dna_profiles fetch error:", profilesErr.message);
      }

      const all = profiles ?? [];
      const remaining = all.filter(
        (p) => !existingSet.has(`${p.media_type}:${p.external_id}`)
      );

      console.log(
        `[backfillCanonicalTags] total=${all.length} already_done=${all.length - remaining.length} todo=${remaining.length} dryRun=${dryRun}`
      );

      return {
        todo: remaining,
        totalInProfiles: all.length,
        alreadyDone: all.length - remaining.length,
      };
    });

    // Step 2: process in chunks
    const processed = await step.run("process-chunks", async () => {
      if (dryRun) {
        console.log(
          `[backfillCanonicalTags] DRY RUN — would process ${todo.todo.length} items`
        );
        return 0;
      }

      let processedCount = 0;

      for (let i = 0; i < todo.todo.length; i += CHUNK_SIZE) {
        const chunk = todo.todo.slice(i, i + CHUNK_SIZE);

        await Promise.allSettled(
          chunk.map((p) =>
            persistCanonicalTags(
              p.media_type as "movie" | "series",
              Number(p.external_id),
              p.dna as Record<string, unknown>
            )
          )
        );

        processedCount += chunk.length;
        console.log(
          `[backfillCanonicalTags] processed=${processedCount}/${todo.todo.length}`
        );
      }

      return processedCount;
    });

    // Step 3: report
    await step.run("report", async () => {
      const summary = {
        ok: true,
        mediaType,
        dryRun,
        totalInProfiles: todo.totalInProfiles,
        alreadyDone: todo.alreadyDone,
        todoCount: todo.todo.length,
        processed: dryRun ? 0 : processed,
      };

      console.log("[backfillCanonicalTags] complete:", JSON.stringify(summary));

      if (jobId) {
        try {
          await sb
            .from("jobs")
            .update({
              status: "completed",
              result: summary,
              finished_at: new Date().toISOString(),
            })
            .eq("id", jobId);
        } catch (err) {
          console.warn("[backfillCanonicalTags] jobs update error:", err);
        }
      }
    });

    return {
      ok: true,
      scope: mediaType,
      processed: dryRun ? 0 : processed,
      skipped: todo.alreadyDone,
      total: todo.totalInProfiles,
      dryRun,
    };
  }
);
