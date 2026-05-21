/**
 * Wave 16 — Library Enrichment Inngest Function.
 *
 * Triggered by "library.imported" event (fired after Letterboxd / series import).
 * Runs a 5-step enrichment pipeline:
 *
 *   1. Fetch items without DNA
 *   2. DNA analysis in 25-item batches (Gemini)
 *   3. External backfill (TMDB vote_average, genres; OMDb imdb_rating, metascore)
 *   4. Embedding generation (Gemini text-embedding-004)
 *   5. Person signature recompute (directors + actors)
 *
 * One instance per user — concurrency key prevents parallel runs for same user.
 * Job tracking via background_jobs table so EnrichmentStatusBanner can poll.
 */

import { inngest } from "../client";
import { trackJob, updateJobStatus } from "@/lib/jobs/track";
import {
  fetchItemsWithoutDna,
  callAnalyzeDnaBatch,
} from "@/lib/dna/batchAnalyze";
import { runBackfillBatch } from "@/lib/admin/backfillExternalRatings";
import { generateEmbeddingsForUser } from "@/lib/embeddings/generator";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { randomUUID } from "crypto";

const DNA_BATCH_SIZE = 25;

export const libraryEnrichment = inngest.createFunction(
  {
    id: "library-enrichment",
    retries: 1,
    concurrency: { limit: 1, key: "event.data.userId" },
    triggers: [{ event: "library.imported" }],
  },
  async ({ event, step }) => {
    const { userId, scope } = event.data as {
      userId: string;
      scope: "movies" | "series" | "music";
    };

    // Track job so banner can display progress
    const jobId = await trackJob(userId, "library-enrichment" as Parameters<typeof trackJob>[1], {
      scope,
      startedAt: new Date().toISOString(),
    });

    try {
      // ── Step 1: Find items without DNA ────────────────────────────────────
      const needsDna = await step.run("fetch-needs-dna", async () => {
        if (scope === "music") return [];
        return fetchItemsWithoutDna(userId, scope as "movies" | "series");
      });

      // ── Step 2: DNA analysis in 25-item batches ───────────────────────────
      for (let i = 0; i < needsDna.length; i += DNA_BATCH_SIZE) {
        const batch = needsDna.slice(i, i + DNA_BATCH_SIZE);
        const batchIndex = Math.floor(i / DNA_BATCH_SIZE);
        await step.run(`dna-batch-${batchIndex}`, async () => {
          const innerScope = scope as "movies" | "series";
          await callAnalyzeDnaBatch(userId, innerScope, batch);
        });
      }

      // ── Step 3: External backfill (TMDB vote, genres; OMDb ratings) ───────
      if (scope === "movies" || scope === "series") {
        await step.run("backfill-external", async () => {
          await runBackfillBatch(scope, { batchSize: 25 });
        });
      }

      // ── Step 4: Embedding generation ──────────────────────────────────────
      const embedResult = await step.run("generate-embeddings", async () => {
        return generateEmbeddingsForUser(
          userId,
          scope as "movies" | "series" | "music"
        );
      });

      // ── Step 5: Person signature recompute ────────────────────────────────
      // FIX 2026-05: event name "persons.recompute" → "person.signatures.recompute"
      // (computePersonSignaturesFn'in dinlediği isim). Eski isim hiç eşleşmediği
      // için library import sonrası director/actor affinity güncellenmiyordu.
      // 2026-05-21: scope'u event'e dahil et. Movies importu → scope="movies"
      // satırlarını günceller, series importu → scope="series" satırlarını
      // günceller. Böylece profile Movies tab'i ve Series tab'i ayrı listeler
      // gösterir.
      if (scope === "movies" || scope === "series") {
        await step.run("recompute-persons", async () => {
          const sbAdmin = getSupabaseAdmin();
          const events: Array<{
            name: "person.signatures.recompute";
            data: {
              jobId: string;
              userId: string;
              personType: "director" | "actor";
              scope: "movies" | "series";
            };
          }> = [];
          for (const personType of ["director", "actor"] as const) {
            const jobId = randomUUID();
            if (sbAdmin) {
              await sbAdmin.from("jobs").insert({
                id: jobId,
                user_id: userId,
                kind: personType === "director" ? "person-sig-director" : "person-sig-actor",
                status: "queued",
                payload: { personType, scope },
              }).then(() => {}, () => {}); // best-effort
            }
            events.push({
              name: "person.signatures.recompute",
              data: { jobId, userId, personType, scope },
            });
          }
          await inngest.send(events);
        });
      }

      if (jobId) {
        await updateJobStatus(jobId, "success", {
          scope,
          dnaAnalyzed: needsDna.length,
          embeddingsGenerated: embedResult.generated,
          embeddingsSkipped: embedResult.skipped,
          finishedAt: new Date().toISOString(),
        });
      }

      return {
        ok: true,
        userId,
        scope,
        dnaCount: needsDna.length,
        embeddingsGenerated: embedResult.generated,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[libraryEnrichment] pipeline error:", errMsg);

      if (jobId) {
        await updateJobStatus(jobId, "failed", null, errMsg);
      }

      throw err; // re-throw so Inngest can retry
    }
  }
);
