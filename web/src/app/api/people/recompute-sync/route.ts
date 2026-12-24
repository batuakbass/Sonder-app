import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { runPersonSignaturesRecomputeSync } from "@/lib/inngest/functions/computePersonSignatures";

export const maxDuration = 60;

type Body = {
  scope: "movies" | "series";
};

/**
 * Senkron recompute: Inngest job kuyruğa atmadan affinity tablosunu
 * doğrudan günceller ve profile cache satırını invalide eder.
 *
 * Aynı request içinde:
 *   - director (movie director / series creator) için affinity hesapla
 *   - actor için affinity hesapla
 *   - user_profile_cache satırını sil → bir sonraki GET fresh compute eder
 */
export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: Partial<Body>;
  try {
    body = (await request.json()) as Partial<Body>;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const scope: "movies" | "series" = body.scope === "series" ? "series" : "movies";

  const [dirRes, actRes] = await Promise.all([
    runPersonSignaturesRecomputeSync(user.id, "director", scope),
    runPersonSignaturesRecomputeSync(user.id, "actor", scope),
  ]);

  // Profile cache satırını invalide et (movies/series ve cross-domain için)
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb
      .from("user_profile_cache")
      .delete()
      .eq("user_id", user.id)
      .in("scope", [scope, "cross-domain"]);
  }

  return NextResponse.json({
    ok: dirRes.ok && actRes.ok,
    scope,
    director: dirRes,
    actor: actRes,
  });
}
