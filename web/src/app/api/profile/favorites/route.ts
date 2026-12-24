/**
 * /api/profile/favorites
 *
 * GET  ?scope=movies|series  → { favorites, centroid }
 * POST { scope, tmdbIds }    → favorileri değiştirir → { ok, saved, centroid }
 *
 * Task E — Letterboxd-tarzı 4 favori. Centroid film detayındaki DNA
 * karşılaştırmasını besler (jenerik anchor yerine kullanıcının favorileri).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  getUserFavorites,
  setUserFavorites,
  computeFavoritesCentroid,
  type FavoriteScope,
} from "@/lib/profile/favorites";

export const maxDuration = 30;

function parseScope(value: unknown): FavoriteScope | null {
  return value === "movies" || value === "series" ? value : null;
}

export async function GET(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  const scope = parseScope(new URL(request.url).searchParams.get("scope"));
  if (!scope) return NextResponse.json({ error: "scope 'movies' veya 'series' olmalı." }, { status: 400 });

  const [favorites, centroid] = await Promise.all([
    getUserFavorites(user.id, scope),
    computeFavoritesCentroid(user.id, scope),
  ]);

  return NextResponse.json({ favorites, centroid });
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: { scope?: unknown; tmdbIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const scope = parseScope(body.scope);
  if (!scope) return NextResponse.json({ error: "scope 'movies' veya 'series' olmalı." }, { status: 400 });

  const tmdbIds = Array.isArray(body.tmdbIds) ? body.tmdbIds.map(Number) : [];

  const result = await setUserFavorites(user.id, scope, tmdbIds);
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "Favoriler kaydedilemedi." }, { status: 500 });
  }

  const centroid = await computeFavoritesCentroid(user.id, scope);
  return NextResponse.json({ ok: true, saved: result.saved, centroid });
}
