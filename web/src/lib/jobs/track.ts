import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type JobKind =
  | "profile-aggregate"
  | "recompute-persons"
  | "backfill-row"
  | "dna-batch"
  | "library-enrichment";

export type JobStatus = "queued" | "running" | "success" | "failed";

export async function trackJob(
  userId: string,
  kind: JobKind,
  payload?: Record<string, unknown>
): Promise<string | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from("background_jobs")
    .insert({ user_id: userId, kind, status: "queued", payload: payload ?? {} })
    .select("id")
    .single();
  if (error) {
    console.warn("[trackJob] insert failed", error);
    return null;
  }
  return (data as { id: string }).id;
}

export async function updateJobStatus(
  jobId: string,
  status: JobStatus,
  result?: Record<string, unknown> | null,
  error?: string
): Promise<void> {
  const client = getSupabaseAdmin();
  if (!client) return;
  await client
    .from("background_jobs")
    .update({
      status,
      result: result ?? null,
      error: error ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId);
}

export async function incrementJobAttempt(jobId: string): Promise<void> {
  const client = getSupabaseAdmin();
  if (!client) return;
  // Atomic increment via RPC or fallback select+update
  await client
    .rpc("bg_jobs_increment_attempt", { p_id: jobId })
    .then(
      () => {},
      async () => {
        // Fallback: select + update
        const { data } = await client
          .from("background_jobs")
          .select("attempts")
          .eq("id", jobId)
          .single();
        const attempts = ((data as { attempts?: number } | null)?.attempts ?? 0) + 1;
        await client
          .from("background_jobs")
          .update({ attempts })
          .eq("id", jobId);
      }
    );
}

export async function getJobStatus(jobId: string): Promise<{
  status: JobStatus;
  result?: unknown;
  error?: string;
  attempts: number;
} | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data } = await client
    .from("background_jobs")
    .select("status, result, error, attempts")
    .eq("id", jobId)
    .single();
  if (!data) return null;
  const row = data as {
    status: JobStatus;
    result?: unknown;
    error?: string;
    attempts: number;
  };
  return row;
}
