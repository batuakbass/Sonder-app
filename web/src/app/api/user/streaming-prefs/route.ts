import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user || user.id === "guest-local") {
    return new Response("Unauthorized", { status: 401 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) return new Response("Server error", { status: 500 });

  const { data } = await sb
    .from("user_preferences")
    .select("streaming_providers, region")
    .eq("user_id", user.id)
    .maybeSingle();

  return Response.json(data ?? { streaming_providers: [], region: "TR" });
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user || user.id === "guest-local") {
    return new Response("Unauthorized", { status: 401 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) return new Response("Server error", { status: 500 });

  let body: { streaming_providers?: string[]; region?: string };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  await sb
    .from("user_preferences")
    .upsert({
      user_id: user.id,
      streaming_providers: body.streaming_providers ?? [],
      region: body.region ?? "TR",
      updated_at: new Date().toISOString(),
    });

  return Response.json({ ok: true });
}
