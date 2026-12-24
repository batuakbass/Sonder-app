import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { buildUserTasteProfile } from "@/lib/recommender/userTasteProfile";
import type { UserTasteProfile } from "@/lib/recommender/userTasteProfile";
import type { MovieDNA } from "@/store/useMovieStore";
import { computeFavoritesCentroid, type FavoritesCentroid } from "@/lib/profile/favorites";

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
  scope: "movies" | "series",
  favCentroid: FavoritesCentroid | null
): string {
  const dna = profile.dna as MovieDNA | null;
  const isSeries = scope === "series";
  const contentLabel = isSeries ? "dizi" : "film";
  const contentLabelUpper = isSeries ? "DİZİLER" : "FİLMLER";

  const r = (n: number) => Math.round(n * 10) / 10;
  const renderAxes = (a: {
    pacing: number; mood: number; complexity: number; visuality: number;
    dialogueDensity?: number; narrativeLinearity?: number; emotionalIntensity?: number; realismLevel?: number;
  }): string =>
    [
      `- Tempo: ${r(a.pacing)}/10`,
      `- Duygusal Pozitiflik: ${r(a.mood)}/10`,
      `- Karmaşıklık: ${r(a.complexity)}/10`,
      `- Görsellik: ${r(a.visuality)}/10`,
      a.dialogueDensity != null ? `- Diyalog Yoğunluğu: ${r(a.dialogueDensity)}/10` : null,
      a.narrativeLinearity != null ? `- Kronoloji: ${r(a.narrativeLinearity)}/10 (yüksek = doğrusal, düşük = kırık/zıplamalı)` : null,
      a.emotionalIntensity != null ? `- Duygusal Yoğunluk: ${r(a.emotionalIntensity)}/10` : null,
      a.realismLevel != null ? `- Gerçekçilik: ${r(a.realismLevel)}/10` : null,
    ].filter(Boolean).join("\n");

  // Kişisel DNA: önce aggregate (user_profile_cache), yoksa 4-favori centroid fallback —
  // böylece aggregate cache boş olsa bile prompt gerçek kişisel sinyal taşır.
  const dnaSource = dna ?? (favCentroid?.centroid ?? null);
  const dnaBlock = dnaSource
    ? `KULLANICININ DNA PROFİLİ (0-10 ölçek, yüksek = daha baskın)${dna ? "" : " — 4 favori filmin ortalamasından"}:\n${renderAxes(dnaSource)}`
    : "KULLANICININ DNA PROFİLİ:\n(Henüz yeterli veri yok — genel atmosfer tercihlerine göre öner)";

  const favBlock = favCentroid
    ? `\n\nFAVORİ ÇAPASI (${favCentroid.sourceCount} favori) — en belirleyici eksenler: ${favCentroid.definingAxes
        .slice(0, 4)
        .map((d) => `${d.label} ${r(d.value)}`)
        .join(", ")}. Önerilerin bu çapaya yakın dursun.`
    : "";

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

${dnaBlock}${favBlock}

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
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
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

  const favCentroid = await computeFavoritesCentroid(user.id, scope).catch(() => null);
  const prompt = buildDefaultPrompt(profile, scope, favCentroid);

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
