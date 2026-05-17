/**
 * Wave 13.3 — Nightly Profile Aggregate Cron
 *
 * Her gece 02:00 UTC'de tum kullanicilarin profil aggregate'ini yeniden hesaplar.
 * Wave 9: computeProfileAggregateForUser icini dolduruldu.
 *
 * Job tracking: her run basinda/sonunda log atar. Hata olursa step basi hatasi
 * Inngest retry mekanizmasiyla yonetilir (retries: 2).
 */

import { inngest } from "../client";
import { computeAggregate, upsertProfileCache } from "@/lib/profile/aggregate";
import { trackJob, updateJobStatus } from "@/lib/jobs/track";

const SCOPES = ["movies", "series", "music", "cross-domain"] as const;

/**
 * Wave 9: Kullanicinin tum 4 scope icin profil aggregate'ini hesapla ve cache'e yaz.
 */
async function computeProfileAggregateForUser(userId: string): Promise<{ ok: boolean; reason?: string }> {
  const jobId = await trackJob(userId, "profile-aggregate", { scopes: SCOPES });
  try {
    for (const scope of SCOPES) {
      const result = await computeAggregate(userId, scope);
      await upsertProfileCache(userId, scope, result);
    }
    if (jobId) await updateJobStatus(jobId, "success", { scopes: SCOPES });
    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (jobId) await updateJobStatus(jobId, "failed", null, errMsg);
    return { ok: false, reason: errMsg };
  }
}

/**
 * Fetch all user IDs that have at least one rated item.
 * Returns empty array if Supabase is not configured.
 */
async function fetchActiveUserIds(): Promise<string[]> {
  try {
    // Lazy-import to avoid hard crash when Supabase env is missing
    const { getSupabaseAdmin } = await import("@/lib/supabase-admin");
    const sb = getSupabaseAdmin();
    if (!sb) return [];

    const { data } = await sb
      .from("movies")
      .select("user_id")
      .gte("rating", 1)
      .limit(5000);

    if (!data) return [];
    const ids = [...new Set(data.map((r: { user_id: string }) => r.user_id))];
    return ids;
  } catch (err) {
    console.error("[profileAggregateNightly] fetchActiveUserIds error", err);
    return [];
  }
}

export const profileAggregateNightly = inngest.createFunction(
  {
    id: "profile-aggregate-nightly",
    retries: 2,
    concurrency: { limit: 3 },
    triggers: [{ cron: "0 2 * * *" }],
  },
  async ({ step }) => {
    const startedAt = new Date().toISOString();
    console.log("[profileAggregateNightly] started at", startedAt);

    const userIds = await step.run("fetch-active-users", async () =>
      fetchActiveUserIds()
    );

    if (userIds.length === 0) {
      console.log("[profileAggregateNightly] no active users, skipping");
      return { ok: true, processed: 0, startedAt, reason: "no_active_users" };
    }

    console.log("[profileAggregateNightly] processing", userIds.length, "users");

    let processed = 0;
    let failed = 0;

    // Process in small batches to avoid Inngest step timeout
    const BATCH_SIZE = 20;
    for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
      const batch = userIds.slice(i, i + BATCH_SIZE);
      const batchIndex = Math.floor(i / BATCH_SIZE);

      await step.run(`process-batch-${batchIndex}`, async () => {
        const results = await Promise.allSettled(
          batch.map((userId) => computeProfileAggregateForUser(userId))
        );

        for (const result of results) {
          if (result.status === "fulfilled" && result.value.ok) {
            processed++;
          } else {
            failed++;
            if (result.status === "rejected") {
              console.error("[profileAggregateNightly] user failed", result.reason);
            }
          }
        }
      });
    }

    const finishedAt = new Date().toISOString();
    console.log("[profileAggregateNightly] finished at", finishedAt, {
      processed,
      failed,
      total: userIds.length,
    });

    return {
      ok: true,
      processed,
      failed,
      total: userIds.length,
      startedAt,
      finishedAt,
    };
  }
);
