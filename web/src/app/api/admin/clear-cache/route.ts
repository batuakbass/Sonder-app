/**
 * Tüm in-memory cache'leri temizle. Dev server restart yapmadan kullanılabilir.
 * GET /api/admin/clear-cache (auth req)
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { invalidatePersonCache } from "@/lib/recommender/personSignature";
import { invalidateCentroid } from "@/lib/cache/centroidCache";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await requireAuth(req);
  if (!user?.id) return NextResponse.json({ error: "auth" }, { status: 401 });

  invalidatePersonCache(user.id);
  invalidateCentroid(user.id);

  return NextResponse.json({
    ok: true,
    cleared: ["personSignature LRU", "centroidCache LRU"],
    userId: user.id,
  });
}
