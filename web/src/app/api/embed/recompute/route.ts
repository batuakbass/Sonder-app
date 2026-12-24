import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { inngest } from "@/lib/inngest/client";
import { randomUUID } from "crypto";

const VALID_SCOPES = ["movie", "series", "music", "book", "person"] as const;
type EmbedScope = (typeof VALID_SCOPES)[number];

const CENTROID_SCOPES = ["movie", "series", "music", "book"] as const;
type CentroidScope = (typeof CENTROID_SCOPES)[number];

interface RequestBody {
  /** Tek item ya da explicit liste için embed.item.requested gönderir. */
  scope?: EmbedScope;
  extIds?: string[];
  text?: string; // tek item embedding'i zenginleştirmek için (caller hazırlar)
  /** Bütün rated item'lar için: embed_then_centroid.
   *  scope movie/series/book → tablodan rating ≥ 6 olanlar çekilir, eksik embedding'ler enqueue edilir,
   *  sonunda centroid.recompute event'i atılır.
   */
  recomputeCentroidFor?: CentroidScope;
}

/**
 * Embed pipeline trigger.
 *
 * 3 mod:
 *  1. { scope, extIds[] }                    — explicit listede her item için embed event
 *  2. { scope, extId, text }                 — tek item, hazır metinle
 *  3. { recomputeCentroidFor: 'movie' }      — user'ın rated item'larının eksik embed'lerini
 *                                              enqueue eder + centroid recompute event tetikler
 */
export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ error: "Job sistemi devre dışı." }, { status: 503 });
  }

  // Mode 3: centroid recompute (user history)
  if (body.recomputeCentroidFor) {
    const scope = body.recomputeCentroidFor;
    if (!CENTROID_SCOPES.includes(scope)) {
      return NextResponse.json({ error: "Geçersiz scope." }, { status: 400 });
    }

    const table = scope === "movie" ? "movies" : scope === "series" ? "series" : scope === "book" ? "books" : null;
    if (!table) {
      return NextResponse.json({ error: "Music scope desteklenmiyor." }, { status: 400 });
    }

    const idCol = scope === "book" ? "external_id" : "tmdb_id";
    const { data: rated } = await sb
      .from(table)
      .select(`${idCol}, rating, title`)
      .eq("user_id", user.id)
      .gte("rating", 6)
      .limit(500);

    const items = (rated ?? []) as Array<Record<string, unknown>>;
    let enqueued = 0;

    // Eksik embedding'leri tespit et — JOIN embeddings; admin client'la
    const extIds: string[] = items
      .map((r) => {
        const v = r[idCol];
        return typeof v === "number" ? String(v) : typeof v === "string" ? v : null;
      })
      .filter((x): x is string => x !== null);

    if (extIds.length > 0) {
      const { data: existing } = await sb
        .from("embeddings")
        .select("ext_id")
        .eq("scope", scope)
        .in("ext_id", extIds);

      const have = new Set((existing ?? []).map((e) => e.ext_id as string));
      const missing = extIds.filter((x) => !have.has(x));

      // Eksikleri Inngest'e at
      for (const extId of missing) {
        await inngest.send({
          name: "embed.item.requested",
          data: { scope, extId },
        });
        enqueued++;
      }
    }

    // Centroid recompute event (eksik embed'ler birkaç saniye içinde dolacak;
    // centroid worker zaten eldekiyle ortalama alır, sonraki tetiklemede taze hesap)
    const centroidJobId = randomUUID();
    await sb.from("jobs").insert({
      id: centroidJobId,
      user_id: user.id,
      kind: `centroid-${scope}`,
      status: "queued",
      payload: { scope, enqueuedEmbeds: enqueued },
    });
    await inngest.send({
      name: "centroid.recompute.requested",
      data: { jobId: centroidJobId, userId: user.id, scope },
    });

    return NextResponse.json(
      { mode: "centroid", scope, enqueuedEmbeds: enqueued, centroidJobId, totalRated: extIds.length },
      { status: 202 },
    );
  }

  // Mode 1/2: explicit scope + extIds (text opsiyonel — tek item için)
  if (!body.scope || !VALID_SCOPES.includes(body.scope)) {
    return NextResponse.json({ error: "scope gerekli (movie|series|music|book|person)." }, { status: 400 });
  }
  if (!Array.isArray(body.extIds) || body.extIds.length === 0) {
    return NextResponse.json({ error: "extIds dizisi gerekli." }, { status: 400 });
  }

  const MAX = 100;
  const safe = body.extIds.slice(0, MAX).filter((x) => typeof x === "string" && x.length > 0);

  let enqueued = 0;
  for (const extId of safe) {
    await inngest.send({
      name: "embed.item.requested",
      data: {
        scope: body.scope,
        extId,
        text: safe.length === 1 ? body.text : undefined,
      },
    });
    enqueued++;
  }

  return NextResponse.json({ mode: "explicit", enqueued, capped: body.extIds.length > MAX }, { status: 202 });
}
