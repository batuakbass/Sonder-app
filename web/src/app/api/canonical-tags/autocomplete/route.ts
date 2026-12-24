import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { UNIVERSAL_TAGS } from "@/lib/recommender/universalTags";

export async function GET(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").toLowerCase().trim();
    const scope = (searchParams.get("scope") ?? "all") as "movies" | "series" | "all";

    // Domain filter
    let filtered = UNIVERSAL_TAGS.filter((tag) => {
      if (scope === "movies") return (tag.domains.film ?? 0) >= 0.5;
      if (scope === "series") return (tag.domains.series ?? 0) >= 0.5;
      return true;
    });

    // If q is empty, return first 12 alphabetically
    if (!q) {
      const sorted = filtered
        .slice()
        .sort((a, b) => a.canonical.localeCompare(b.canonical, "tr"))
        .slice(0, 12);
      return NextResponse.json({
        matches: sorted.map((t) => ({
          canonical: t.canonical,
          sampleAliases: t.aliases.slice(0, 3),
        })),
      });
    }

    // Score each tag
    type ScoredEntry = { canonical: string; sampleAliases: string[]; score: number };
    const scored: ScoredEntry[] = [];

    for (const tag of filtered) {
      const canonical = tag.canonical.toLowerCase();
      let score = 0;

      if (canonical === q) {
        score = 100;
      } else if (canonical.startsWith(q)) {
        score = 50;
      } else if (canonical.includes(q)) {
        score = 30;
      } else {
        // Check aliases
        const aliasExact = tag.aliases.some((a) => a.toLowerCase() === q);
        if (aliasExact) {
          score = 25;
        } else {
          const aliasContains = tag.aliases.some((a) => a.toLowerCase().includes(q));
          if (aliasContains) {
            score = 10;
          }
        }
      }

      if (score > 0) {
        scored.push({
          canonical: tag.canonical,
          sampleAliases: tag.aliases.slice(0, 3),
          score,
        });
      }
    }

    const top10 = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(({ canonical, sampleAliases }) => ({ canonical, sampleAliases }));

    return NextResponse.json({ matches: top10 });
  } catch (err) {
    console.error("[canonical-tags/autocomplete] error:", err);
    return NextResponse.json({ error: "Sunucu hatası." }, { status: 500 });
  }
}
