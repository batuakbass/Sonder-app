import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { inngest } from "@/lib/inngest/client";
import { randomUUID } from "crypto";
import type { PersonType } from "@/lib/recommender/personSignature";

type Body = {
  personType: "director" | "artist" | "actor";
  /** 2026-05-21: hangi domain'den hesaplanacak. Movies / series / music. */
  scope?: "movies" | "series" | "music";
};

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: Partial<Body>;
  try {
    body = (await request.json()) as Partial<Body>;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const personType = body.personType;
  if (personType !== "director" && personType !== "artist" && personType !== "actor") {
    return NextResponse.json(
      { error: "personType 'director', 'actor' veya 'artist' olmalı." },
      { status: 400 }
    );
  }

  // Scope normalize — artist için music, diğerleri için movies/series serbest.
  const scope: "movies" | "series" | "music" =
    personType === "artist"
      ? "music"
      : body.scope === "series"
        ? "series"
        : "movies";

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Job sistemi devre dışı." }, { status: 503 });

  const jobId = randomUUID();
  const kind =
    personType === "director"
      ? "person-sig-director"
      : personType === "actor"
      ? "person-sig-actor"
      : "person-sig-artist";

  const { error } = await sb.from("jobs").insert({
    id: jobId,
    user_id: user.id,
    kind,
    status: "queued",
    payload: { personType, scope },
  });
  if (error) return NextResponse.json({ error: "Job oluşturulamadı." }, { status: 500 });

  await inngest.send({
    name: "person.signatures.recompute",
    data: {
      jobId,
      userId: user.id,
      personType: personType as PersonType,
      scope,
    },
  });

  return NextResponse.json({ jobId, status: "queued", scope }, { status: 202 });
}
