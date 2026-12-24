import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { buildUserTasteProfile } from "@/lib/recommender/userTasteProfile";

export async function GET(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") as "movies" | "series" | null;

    if (!scope || (scope !== "movies" && scope !== "series")) {
      return NextResponse.json(
        { error: "scope parametresi gerekli: 'movies' veya 'series'" },
        { status: 400 }
      );
    }

    const tasteScope = scope === "movies" ? "movie" : "series";
    const profile = await buildUserTasteProfile(user.id, tasteScope);

    const freqMap = profile.userCanonicalTagFrequency;

    if (!freqMap || freqMap.size === 0) {
      return NextResponse.json({
        tags: [],
        totalAnalyzed: profile.totalRated,
      });
    }

    // Sort by frequency descending, take top 20
    const sorted = Array.from(freqMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([tag, frequency]) => ({ tag, frequency }));

    return NextResponse.json({
      tags: sorted,
      totalAnalyzed: profile.totalRated,
    });
  } catch (err) {
    console.error("[user/canonical-tags] error:", err);
    return NextResponse.json({ error: "Sunucu hatası." }, { status: 500 });
  }
}
