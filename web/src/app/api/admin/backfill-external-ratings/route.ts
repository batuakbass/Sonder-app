/**
 * POST /api/admin/backfill-external-ratings
 *
 * Wave 7 — idempotent, resumable backfill endpoint.
 * Fills tmdb_vote_average, imdb_rating, metascore, genres for movies/series rows.
 *
 * Admin-only (ADMIN_EMAILS env whitelist).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getOmdbBySearch } from "@/lib/external/omdb";
import { z } from "zod";

export const maxDuration = 60;

const TMDB_BASE = "https://api.themoviedb.org/3";

// ── Input validation ──────────────────────────────────────────────────────────

const InputSchema = z.object({
  scope: z.enum(["movies", "series"]),
  batchSize: z.number().int().min(5).max(100).default(25),
  dryRun: z.boolean().default(false),
});

type Input = z.infer<typeof InputSchema>;

// ── TMDB detail fetcher (inline — no extra import needed) ─────────────────────

interface TmdbMovieDetail {
  vote_average?: number;
  genres?: { name: string }[];
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
}

async function fetchTmdbDetail(
  tmdbId: number,
  scope: "movies" | "series",
  apiKey: string
): Promise<TmdbMovieDetail | null> {
  const endpoint = scope === "movies" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  try {
    const res = await fetch(`${TMDB_BASE}/${endpoint}?api_key=${apiKey}&language=en-US`, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) throw new Error(`TMDB_${res.status}`);
      return null;
    }
    return (await res.json()) as TmdbMovieDetail;
  } catch (err) {
    throw err; // propagate for circuit breaker feedback
  }
}

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  // Auth
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  // Admin check
  const adminEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (adminEmails.length > 0) {
    const userEmail = ((user as { email?: string }).email || "").toLowerCase();
    if (!adminEmails.includes(userEmail)) {
      return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
    }
  }

  // Supabase admin
  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Supabase admin eksik." }, { status: 503 });

  // TMDB key
  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!tmdbKey) return NextResponse.json({ error: "TMDB_API_KEY eksik." }, { status: 503 });

  // Parse & validate input
  let input: Input;
  try {
    const body = await req.json();
    input = InputSchema.parse(body);
  } catch (err) {
    return NextResponse.json(
      { error: "Geçersiz istek.", details: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }

  const { scope, batchSize, dryRun } = input;
  const progressId = `external-ratings:${scope}`;

  // ── dryRun mode — count + cursor only, no writes ──────────────────────────
  if (dryRun) {
    const { count } = await sb
      .from(scope)
      .select("*", { count: "exact", head: true });

    const { data: progress } = await sb
      .from("backfill_progress")
      .select("done, cursor, status")
      .eq("id", progressId)
      .maybeSingle();

    return NextResponse.json({
      done: progress?.done ?? 0,
      total: count ?? 0,
      status: progress?.status ?? "pending",
      nextCursor: progress?.cursor ?? null,
      recommendedBatchSize: batchSize,
      partial: false,
      dryRun: true,
    });
  }

  // ── Ensure backfill_progress row exists ───────────────────────────────────
  const { data: existingProgress } = await sb
    .from("backfill_progress")
    .select("*")
    .eq("id", progressId)
    .maybeSingle();

  let total: number;
  let currentDone: number;
  let currentCursor: string | null;
  let currentStatus: string;

  if (!existingProgress) {
    // First call — count total rows and create progress row
    const { count: rowCount } = await sb
      .from(scope)
      .select("*", { count: "exact", head: true });

    total = rowCount ?? 0;
    currentDone = 0;
    currentCursor = null;
    currentStatus = "running";

    await sb.from("backfill_progress").insert({
      id: progressId,
      total,
      done: 0,
      cursor: null,
      status: "running",
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  } else {
    total = existingProgress.total as number;
    currentDone = existingProgress.done as number;
    currentCursor = existingProgress.cursor as string | null;
    currentStatus = existingProgress.status as string;

    // If already succeeded, return
    if (currentStatus === "success") {
      return NextResponse.json({
        done: currentDone,
        total,
        status: "success",
        nextCursor: null,
        recommendedBatchSize: batchSize,
        partial: false,
      });
    }

    // Mark as running if paused/failed (resuming)
    await sb
      .from("backfill_progress")
      .update({ status: "running", updated_at: new Date().toISOString() })
      .eq("id", progressId);
    currentStatus = "running";
  }

  // ── Fetch next batch of rows ───────────────────────────────────────────────
  let query = sb
    .from(scope)
    .select("id, tmdb_id, title, year")
    .order("tmdb_id", { ascending: true })
    .limit(batchSize);

  if (currentCursor) {
    query = query.gt("tmdb_id", parseInt(currentCursor, 10));
  }

  const { data: rows, error: rowsError } = await query;

  if (rowsError) {
    await sb
      .from("backfill_progress")
      .update({ status: "failed", error_sample: rowsError.message, updated_at: new Date().toISOString() })
      .eq("id", progressId);
    return NextResponse.json({ error: "Satır çekme hatası.", details: rowsError.message }, { status: 500 });
  }

  if (!rows || rows.length === 0) {
    // No more rows — done
    await sb
      .from("backfill_progress")
      .update({ status: "success", done: total, updated_at: new Date().toISOString() })
      .eq("id", progressId);
    return NextResponse.json({
      done: total,
      total,
      status: "success",
      nextCursor: null,
      recommendedBatchSize: batchSize,
      partial: false,
    });
  }

  // ── Process batch with circuit breaker feedback ───────────────────────────
  let tmdbFailCount = 0;
  let tmdbTotalCount = 0;
  const errors: string[] = [];
  let lastTmdbId: string | null = null;

  for (const row of rows) {
    const tmdbId = row.tmdb_id as number;
    const title = (row.title as string) || "";
    const yearStr = (row.year as string) || "";
    const year = yearStr ? parseInt(yearStr, 10) : undefined;

    tmdbTotalCount++;
    lastTmdbId = String(tmdbId);

    try {
      // Parallel TMDB + OMDb fetch
      const [tmdbDetail, omdbDetail] = await Promise.allSettled([
        fetchTmdbDetail(tmdbId, scope, tmdbKey),
        getOmdbBySearch(title, year),
      ]);

      const tmdbData = tmdbDetail.status === "fulfilled" ? tmdbDetail.value : null;
      const omdbData = omdbDetail.status === "fulfilled" ? omdbDetail.value : null;

      if (tmdbDetail.status === "rejected") {
        tmdbFailCount++;
        errors.push(`tmdb:${tmdbId} — ${String(tmdbDetail.reason)}`);
      }
      if (omdbDetail.status === "rejected") {
        errors.push(`omdb:${tmdbId}/${title} — ${String(omdbDetail.reason)}`);
      }

      // Build UPSERT payload — only fields that have values
      const update: Record<string, unknown> = {};

      if (tmdbData?.vote_average != null) {
        update.tmdb_vote_average = tmdbData.vote_average;
      }
      if (tmdbData?.genres && tmdbData.genres.length > 0) {
        update.genres = tmdbData.genres.map((g) => g.name);
      }
      if (omdbData?.imdbRating != null) {
        update.imdb_rating = omdbData.imdbRating;
      }
      if (scope === "movies" && omdbData?.metascore != null) {
        update.metascore = omdbData.metascore;
      }

      // UPSERT only if we have something to write (idempotent)
      if (Object.keys(update).length > 0) {
        const { error: upsertError } = await sb
          .from(scope)
          .update(update)
          .eq("id", row.id as string);

        if (upsertError) {
          errors.push(`upsert:${tmdbId} — ${upsertError.message}`);
        }
      }
    } catch (err) {
      tmdbFailCount++;
      errors.push(`batch:${tmdbId} — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ── Circuit breaker feedback — reduce batchSize if TMDB fail rate > 30% ──
  const tmdbFailRate = tmdbTotalCount > 0 ? tmdbFailCount / tmdbTotalCount : 0;
  const recommendedBatchSize = tmdbFailRate > 0.3 ? Math.max(5, Math.floor(batchSize / 2)) : batchSize;

  // ── Update progress ───────────────────────────────────────────────────────
  const newDone = currentDone + rows.length;
  const isDone = newDone >= total;
  const newStatus = isDone ? "success" : "running";

  await sb
    .from("backfill_progress")
    .update({
      done: newDone,
      cursor: lastTmdbId,
      status: newStatus,
      error_sample: errors.length > 0 ? errors[0] : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", progressId);

  return NextResponse.json({
    done: newDone,
    total,
    status: newStatus,
    nextCursor: isDone ? null : lastTmdbId,
    recommendedBatchSize,
    partial: errors.length > 0,
    errors: errors.length > 0 ? errors.slice(0, 10) : undefined,
  });
}
