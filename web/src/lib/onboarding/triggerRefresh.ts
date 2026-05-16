/**
 * triggerRefresh.ts
 *
 * Reusable helper: kullanıcı için tam embedding + centroid + person signature
 * pipeline'ını tek çağrıda Inngest'e enqueue eder.
 *
 * Endpoint çağrısı yerine direkt Inngest + Supabase kullanır,
 * böylece /api/onboarding/refresh ve bu helper aynı mantığı paylaşır.
 */

import { inngest } from "@/lib/inngest/client";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { randomUUID } from "crypto";

export interface RefreshResult {
  enqueued: {
    embeddings: Record<string, number>;
    centroids: number;
    personSignatures: number;
  };
  jobIds: string[];
  errors: string[];
}

const CENTROID_SCOPES = ["movie", "series", "music", "book"] as const;
type CentroidScope = (typeof CENTROID_SCOPES)[number];

/** DB table + id column for each scope (music has no rating table). */
const SCOPE_META: Record<
  string,
  { table: string; idCol: string } | null
> = {
  movie: { table: "movies", idCol: "tmdb_id" },
  series: { table: "series", idCol: "tmdb_id" },
  book: { table: "books", idCol: "external_id" },
  music: null, // no rating table; skip missing-embed check
};

export async function triggerFullRefresh(userId: string): Promise<RefreshResult> {
  const sb = getSupabaseAdmin();

  const errors: string[] = [];
  const jobIds: string[] = [];
  const embeddingCounts: Record<string, number> = {
    movie: 0,
    series: 0,
    book: 0,
  };
  let centroidsEnqueued = 0;
  let personSignaturesEnqueued = 0;

  // ── Build all async tasks ──────────────────────────────────────────────────

  const tasks: Promise<void>[] = [];

  // 1. Per-scope: find missing embeddings + send embed events + centroid event
  for (const scope of CENTROID_SCOPES) {
    tasks.push(
      (async () => {
        try {
          const meta = SCOPE_META[scope];

          // For scopes with a ratings table, detect missing embeddings
          if (meta && sb) {
            const { data: rated } = await sb
              .from(meta.table)
              .select(`${meta.idCol}, rating`)
              .eq("user_id", userId)
              .gte("rating", 6)
              .limit(500);

            const items = (rated ?? []) as unknown as Array<Record<string, unknown>>;
            const extIds: string[] = items
              .map((r) => {
                const v = r[meta.idCol];
                return typeof v === "number"
                  ? String(v)
                  : typeof v === "string"
                  ? v
                  : null;
              })
              .filter((x): x is string => x !== null);

            if (extIds.length > 0) {
              const { data: existing } = await sb
                .from("embeddings")
                .select("ext_id")
                .eq("scope", scope)
                .in("ext_id", extIds);

              const have = new Set(
                (existing ?? []).map((e) => e.ext_id as string)
              );
              const missing = extIds.filter((x) => !have.has(x));

              for (const extId of missing) {
                await inngest.send({
                  name: "embed.item.requested",
                  data: { scope, extId },
                });
                embeddingCounts[scope] = (embeddingCounts[scope] ?? 0) + 1;
              }
            }
          }

          // Centroid recompute for this scope
          if (sb) {
            const centroidJobId = randomUUID();
            const { error } = await sb.from("jobs").insert({
              id: centroidJobId,
              user_id: userId,
              kind: `centroid-${scope}`,
              status: "queued",
              payload: { scope },
            });
            if (!error) {
              jobIds.push(centroidJobId);
            }
            await inngest.send({
              name: "centroid.recompute.requested",
              data: {
                jobId: error ? undefined : centroidJobId,
                userId,
                scope: scope as CentroidScope,
              },
            });
            centroidsEnqueued++;
          } else {
            // No admin client — still fire centroid event without job row
            await inngest.send({
              name: "centroid.recompute.requested",
              data: { userId, scope: scope as CentroidScope },
            });
            centroidsEnqueued++;
          }
        } catch (err) {
          errors.push(
            `scope=${scope}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      })()
    );
  }

  // 2. Person signature events (director + artist)
  for (const personType of ["director", "artist"] as const) {
    tasks.push(
      (async () => {
        try {
          const kind =
            personType === "director"
              ? "person-sig-director"
              : "person-sig-artist";
          const jobId = randomUUID();

          if (sb) {
            const { error } = await sb.from("jobs").insert({
              id: jobId,
              user_id: userId,
              kind,
              status: "queued",
              payload: { personType },
            });
            if (!error) {
              jobIds.push(jobId);
            }
            await inngest.send({
              name: "person.signatures.recompute",
              data: {
                jobId: error ? jobId : jobId, // always send, row may or may not exist
                userId,
                personType,
              },
            });
          } else {
            await inngest.send({
              name: "person.signatures.recompute",
              data: { jobId, userId, personType },
            });
          }
          personSignaturesEnqueued++;
        } catch (err) {
          errors.push(
            `personType=${personType}: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      })()
    );
  }

  await Promise.allSettled(tasks);

  return {
    enqueued: {
      embeddings: embeddingCounts,
      centroids: centroidsEnqueued,
      personSignatures: personSignaturesEnqueued,
    },
    jobIds,
    errors,
  };
}
