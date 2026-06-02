/**
 * POST /api/admin/sync-curated-lists
 * Admin-only — MDBList popüler listelerini çekip curated_lists tablolarına yazar.
 * Body (opsiyonel): { maxLists?: number; itemsPerList?: number }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { syncCuratedListsFromMdb } from "@/lib/curated/syncCuratedLists";

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  const adminEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (adminEmails.length > 0) {
    const email = ((user as { email?: string }).email || "").toLowerCase();
    if (!adminEmails.includes(email)) {
      return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
    }
  }

  let body: { maxLists?: number; itemsPerList?: number } = {};
  try {
    body = await req.json();
  } catch {
    // gövdesiz çağrı — varsayılanlar
  }

  const result = await syncCuratedListsFromMdb(body);
  return NextResponse.json(result);
}
