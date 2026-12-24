/**
 * POST /api/admin/sync-curated-lists
 * Admin-only — MDBList popüler listelerini çekip curated_lists tablolarına yazar.
 * Body (opsiyonel): { maxLists?: number; itemsPerList?: number }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { syncCuratedListsFromMdb } from "@/lib/curated/syncCuratedLists";

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin.response) return admin.response;

  let body: { maxLists?: number; itemsPerList?: number } = {};
  try {
    body = await req.json();
  } catch {
    // gövdesiz çağrı — varsayılanlar
  }

  const result = await syncCuratedListsFromMdb(body);
  return NextResponse.json(result);
}
