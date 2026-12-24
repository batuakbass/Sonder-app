import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { triggerFullRefresh } from "@/lib/onboarding/triggerRefresh";

/**
 * POST /api/onboarding/refresh
 *
 * Tek çağrıda kullanıcının tüm embedding + centroid + person-signature
 * pipeline'ını arka planda tetikler. Inngest worker'ları işleri alır.
 *
 * Kullanım:
 *   - Login sonrası (per-session, client-side localStorage dedup ile)
 *   - Library import tamamlandıktan sonra (fire-and-forget)
 */
export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  // guest-local kullanıcı için gerçek embedding olmaz
  if (user.id === "guest-local") {
    return NextResponse.json(
      { error: "Authenticated Supabase session gerekli." },
      { status: 403 }
    );
  }

  const result = await triggerFullRefresh(user.id);

  const response: {
    enqueued: typeof result.enqueued;
    jobIds: string[];
    errors?: string[];
  } = {
    enqueued: result.enqueued,
    jobIds: result.jobIds,
  };

  if (result.errors.length > 0) {
    response.errors = result.errors;
  }

  return NextResponse.json(response, { status: 202 });
}
