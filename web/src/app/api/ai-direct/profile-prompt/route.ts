import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { buildUserTasteProfile } from "@/lib/recommender/userTasteProfile";
import type { UserTasteProfile } from "@/lib/recommender/userTasteProfile";
import type { MovieDNA } from "@/store/useMovieStore";

export const maxDuration = 30;

// ── Helper: top-n canonical tags sorted by frequency ─────────────────────────
function topCanonicalTags(
  profile: UserTasteProfile,
  n: number
): Array<{ tag: string; freq: number }> {
  return [...profile.userCanonicalTagFrequency.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([tag, freq]) => ({ tag, freq }));
}

// ── Default prompt builder ────────────────────────────────────────────────────
function buildDefaultPrompt(
  profile: UserTasteProfile,
  scope: "movies" | "series"
): string {
  const dna = profile.dna as MovieDNA | null;
  const isSeries = scope === "series";
  const contentLabel = isSeries ? "dizi" : "film";
  const contentLabelUpper = isSeries ? "DİZİLER" : "FİLMLER";

  // Fallback if DNA is missing
  const dnaBlock = dna
    ? `KULLANICININ DNA PROFİLİ (0-10 ölçek, yüksek = daha baskın):
- Tempo: ${dna.pacing}/10
- Duygusal Pozitiflik: ${dna.mood}/10
- Karmaşıklık: ${dna.complexity}/10
- Görsellik: ${dna.visuality}/10${dna.dialogueDensity != null ? "\n- Diyalog Yoğunluğu: " + dna.dialogueDensity + "/10" : ""}${dna.narrativeLinearity != null ? "\n- Kronoloji: " + dna.narrativeLinearity + "/10 (yüksek = doğrusal, düşük = kırık/zıplamalı)" : ""}${dna.emotionalIntensity != null ? "\n- Duygusal Yoğunluk: " + dna.emotionalIntensity + "/10" : ""}${dna.realismLevel != null ? "\n- Gerçekçilik: " + dna.realismLevel + "/10" : ""}`
    : "KULLANICININ DNA PROFİLİ:\n(Henüz yeterli veri yok — genel atmosfer tercihlerine göre öner)";

  const topTags = topCanonicalTags(profile, 15);
  const tagsBlock =
    topTags.length > 0
      ? topTags.map((t) => `- ${t.tag} (×${Math.round(t.freq)})`).join("\n")
      : "(Henüz yeterli tema verisi yok)";

  // 2026-05: top 5 → top 8 (kullanıcı talebi — daha güçlü person sinyali AI'a)
  const directorsBlock =
    profile.topDirectors.length > 0
      ? profile.topDirectors
          .slice(0, 8)
          .map((d, i) => `${i + 1}. ${d.name} (affinity ${d.affinityScore.toFixed(0)}, ${d.interactionCount} eser)`)
          .join("\n")
      : "(Veri yok)";

  const actorsBlock =
    profile.topActors.length > 0
      ? profile.topActors
          .slice(0, 8)
          .map((a, i) => `${i + 1}. ${a.name} (affinity ${a.affinityScore.toFixed(0)}, ${a.interactionCount} eser)`)
          .join("\n")
      : "(Veri yok)";

  const topRatedBlock =
    profile.topRated.length > 0
      ? profile.topRated
          .slice(0, 10)
          .map((r) => `- ${r.title}`)
          .join("\n")
      : "(Henüz yüksek puanlı içerik yok)";

  return `Sen kıdemli bir sinema/dizi küratörüsün. Aşağıdaki kullanıcının zevk profiline göre 15 ${contentLabel} öner.

${dnaBlock}

SEVDİĞİ KANONİK TEMALAR (frekans sıralı):
${tagsBlock}

FAVORİ YÖNETMENLER:
${directorsBlock}

FAVORİ OYUNCULAR:
${actorsBlock}

EN ÇOK BEĞENDİĞİ ${contentLabelUpper} (rating ≥ 8):
${topRatedBlock}

GÖREVI:
Bu profile ÇOK YAKIN, kullanıcının HENÜZ İZLEMEDİĞİ 15 ${contentLabel} öner. Saygın ve bilinen yapımlar olsun (IMDB ≥ 6.5). Derin analiz yap — sadece tür benzerliği değil, yukarıdaki DNA ve tematik tercihlerle gerçek atmosfer eşleşmesi ara. Her öneri için 1-2 cümlelik Türkçe gerekçe yaz ("sevdiğin Melankoli + Psikolojik Gerilim kombinasyonuna oturuyor" tarzı).

ÇIKTI FORMATI — sadece geçerli JSON, başka açıklama yok:
{"recommendations":[{"title":"...","year":"YYYY","reason":"Türkçe gerekçe"},...]}`; // eslint-disable-line no-useless-escape
}

// ── GET /api/ai-direct/profile-prompt?scope=movies|series ─────────────────────
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const scopeParam = searchParams.get("scope") ?? "movies";
  const scope: "movies" | "series" = scopeParam === "series" ? "series" : "movies";
  const tasteScope = scope === "movies" ? "movie" : "series";

  let profile: UserTasteProfile;
  try {
    profile = await buildUserTasteProfile(user.id, tasteScope);
  } catch (err) {
    console.error("[ai-direct/profile-prompt] buildUserTasteProfile error:", err);
    return NextResponse.json({ error: "Profil yüklenemedi." }, { status: 503 });
  }

  const prompt = buildDefaultPrompt(profile, scope);

  const topTags = topCanonicalTags(profile, 8);
  const topPersons = [
    ...profile.topDirectors.slice(0, 8).map((d) => d.name),
    ...profile.topActors.slice(0, 8).map((a) => a.name),
  ];

  return NextResponse.json({
    prompt,
    profileSummary: {
      totalRated: profile.totalRated,
      topThemes: topTags.map((t) => t.tag),
      topPersons,
    },
  });
}
