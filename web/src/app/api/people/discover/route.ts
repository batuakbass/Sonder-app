import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  getUserTopPersons,
  getPersonSignature,
  type PersonSignatureDna,
  type PersonType,
} from "@/lib/recommender/personSignature";

type Body = {
  personType: "director" | "artist";
  limit?: number;
};

interface CandidateRow {
  person_type: string;
  ext_id: string;
  name: string;
  signature: PersonSignatureDna;
}

interface DiscoverItem {
  extId: string;
  name: string;
  reason: string;
  sourcePersonName: string;
  score: number;
}

function overlapCount(a: string[], b: string[]): number {
  const setB = new Set(b);
  return a.filter((x) => setB.has(x)).length;
}

function numericDistance(a: PersonSignatureDna, b: PersonSignatureDna): number {
  const keys: Array<keyof Pick<PersonSignatureDna, "pacing" | "mood" | "complexity" | "visuality">> =
    ["pacing", "mood", "complexity", "visuality"];
  let sumSq = 0;
  let dims = 0;
  for (const k of keys) {
    const av = a[k];
    const bv = b[k];
    if (typeof av === "number" && typeof bv === "number") {
      const diff = (av - bv) / 10; // normalize to [0,1]
      sumSq += diff * diff;
      dims++;
    }
  }
  if (dims === 0) return 1; // max distance if no common numeric dims
  return Math.sqrt(sumSq / dims); // [0, 1]
}

function buildReason(sourceName: string, sig: PersonSignatureDna): string {
  const themes = sig.dominantThemes.slice(0, 2);
  const atmo = sig.dominantAtmosphere.slice(0, 1);

  if (themes.length > 0 && atmo.length > 0) {
    return `Sevdiğin ${sourceName}'a benzer ${atmo[0].toLowerCase()} atmosfere ve ${themes.join(", ")} temalarına sahip`;
  }
  if (themes.length > 0) {
    return `Sevdiğin ${sourceName} gibi ${themes.join(", ")} temalarını işliyor`;
  }
  if (atmo.length > 0) {
    return `Sevdiğin ${sourceName}'a benzer ${atmo[0].toLowerCase()} atmosfere sahip`;
  }
  return `Sevdiğin ${sourceName} ile benzer imzaya sahip`;
}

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
  if (personType !== "director" && personType !== "artist") {
    return NextResponse.json(
      { error: "personType 'director' veya 'artist' olmalı." },
      { status: 400 }
    );
  }

  const limit = typeof body.limit === "number" && body.limit > 0 ? body.limit : 20;

  // 1. Kullanıcının top person'larını al
  const topPersons = await getUserTopPersons(user.id, personType as PersonType, limit);
  if (topPersons.length === 0) {
    return NextResponse.json({ items: [] });
  }

  const topExtIds = new Set(topPersons.map((p) => p.extId));

  // 2. Her top person için imzasını çek
  const topSignatures = await Promise.all(
    topPersons.map((p) => getPersonSignature(personType as PersonType, p.extId))
  );

  // 3. Kullanıcının top person'larının dominant tag'lerini topla
  const allThemes: string[] = [];
  const allAtmo: string[] = [];
  for (const sig of topSignatures) {
    if (!sig) continue;
    allThemes.push(...sig.signature.dominantThemes);
    allAtmo.push(...sig.signature.dominantAtmosphere);
  }

  // 4. DB'den aynı tipteki diğer person'ları çek (user'ın etkileşmedikleri)
  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ items: [] });

  const topExtIdsArr = Array.from(topExtIds);

  const { data: candidateRows, error } = await sb
    .from("person_signatures")
    .select("person_type, ext_id, name, signature")
    .eq("person_type", personType)
    .not("ext_id", "in", `(${topExtIdsArr.map((id) => `"${id}"`).join(",")})`)
    .limit(100);

  if (error || !candidateRows || candidateRows.length === 0) {
    return NextResponse.json({ items: [] });
  }

  const candidates = candidateRows as CandidateRow[];

  // 5. Her aday için skor hesapla
  // En iyi matching top person ile eşleştir
  const scored: Array<DiscoverItem> = [];

  for (const candidate of candidates) {
    let bestScore = -1;
    let bestSourceName = "";
    let bestReason = "";

    for (let i = 0; i < topSignatures.length; i++) {
      const topSig = topSignatures[i];
      if (!topSig) continue;

      const themesOverlap = overlapCount(
        candidate.signature.dominantThemes,
        topSig.signature.dominantThemes
      );
      const dist = numericDistance(candidate.signature, topSig.signature);

      // Normalize themes overlap: max possible is 4 (slice(0,4) in computePersonSignature)
      const normalizedOverlap = themesOverlap / 4;
      const score = normalizedOverlap * 0.6 + (1 - dist) * 0.4;

      if (score > bestScore) {
        bestScore = score;
        bestSourceName = topSig.name;
        bestReason = buildReason(topSig.name, candidate.signature);
      }
    }

    if (bestScore < 0) continue;

    scored.push({
      extId: candidate.ext_id,
      name: candidate.name,
      reason: bestReason,
      sourcePersonName: bestSourceName,
      score: +bestScore.toFixed(3),
    });
  }

  // 6. Top N'i döndür
  scored.sort((a, b) => b.score - a.score);
  const items = scored.slice(0, limit);

  return NextResponse.json({ items });
}
