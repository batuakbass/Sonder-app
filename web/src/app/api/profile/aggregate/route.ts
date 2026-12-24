/**
 * POST /api/profile/aggregate
 *
 * Wave 9 — Cache-backed profile aggregate endpoint.
 * Returns DNA, top persons, letterboxd stats, cross-domain bridges.
 *
 * Query/body params:
 *   scope: "movies" | "series" | "music" | "cross-domain"
 *   forceRefresh?: boolean
 *   includeFailures?: boolean
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  computeAggregate,
  upsertProfileCache,
  mapCacheRow,
  type ProfileScope,
} from "@/lib/profile/aggregate";

export const maxDuration = 60;

const VALID_SCOPES: ProfileScope[] = ["movies", "series", "music", "cross-domain"];
const CACHE_TTL_MS = 24 * 3600_000; // 24 hours

export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Auth
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const userId = user.id;

  // 2. Parse scope from searchParams or body
  const url = new URL(request.url);
  let scope: ProfileScope = "movies";
  let forceRefresh = false;

  const scopeParam = url.searchParams.get("scope");
  if (scopeParam && VALID_SCOPES.includes(scopeParam as ProfileScope)) {
    scope = scopeParam as ProfileScope;
  }
  const forceParam = url.searchParams.get("forceRefresh");
  if (forceParam === "true") forceRefresh = true;

  // Try to parse body as well
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (body) {
      if (
        typeof body.scope === "string" &&
        VALID_SCOPES.includes(body.scope as ProfileScope)
      ) {
        scope = body.scope as ProfileScope;
      }
      if (body.forceRefresh === true) forceRefresh = true;
    }
  } catch {
    // Body parse failed — use searchParams values
  }

  // 3. Cache lookup (skip if forceRefresh)
  if (!forceRefresh) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data } = await client
        .from("user_profile_cache")
        .select("*")
        .eq("user_id", userId)
        .eq("scope", scope)
        .single();

      if (
        data &&
        Date.now() - new Date((data as { computed_at: string }).computed_at).getTime() <
          CACHE_TTL_MS
      ) {
        const row = data as Record<string, unknown>;
        return NextResponse.json({
          ...mapCacheRow(row),
          cached: true,
          cachedAt: row.computed_at,
          partial: (row.partial as boolean) ?? false,
          failures: (row.failures as string[]) ?? [],
        });
      }
    }
  }

  // 4. Live compute
  const result = await computeAggregate(userId, scope);

  // 5. Persist to cache
  await upsertProfileCache(userId, scope, result);

  // 6. Return response
  return NextResponse.json({
    ...result,
    cached: false,
    failures: result.failures.length > 0 ? result.failures : undefined,
  });
}
