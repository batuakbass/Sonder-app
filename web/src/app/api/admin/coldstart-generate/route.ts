import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { addColdStartItem } from "@/lib/recommender/coldStart";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 60;

interface GeminiSuggestion {
  title: string;
  year?: string;
  artist?: string;        // music için
  author?: string;        // book için
  reason: string;
  moodTags?: string[];
  era?: string;
}

const SCOPES = ["movie", "series", "music", "book"] as const;
type Scope = (typeof SCOPES)[number];

const PROMPTS: Record<Scope, string> = {
  movie: `Sen sinema küratörüsün. Aşağıdaki 4 mood için her biri için 12 olmak üzere TOPLAM 48 başyapıt FİLM öner. Her biri evrensel kabul görmüş, eleştirmenlerce övülen, yıllar geçince popülaritesini kaybetmemiş klasiklerden seçilsin. Mood'lar: melankolik, enerjik, düşündürücü, eğlenceli.

Sadece JSON döndür:
{"items":[{"title":"...","year":"YYYY","reason":"...","moodTags":["melankolik"],"era":"classic|modern|current"}]}

48 eleman zorunlu.`,

  series: `Sen dizi küratörüsün. 4 mood × 12 dizi = 48 evrensel başyapıt dizi öner. Mood'lar: melankolik, enerjik, düşündürücü, eğlenceli.

Sadece JSON döndür:
{"items":[{"title":"...","year":"YYYY","reason":"...","moodTags":["melankolik"],"era":"classic|modern|current"}]}

48 eleman zorunlu.`,

  music: `Sen müzik küratörüsün. 4 mood × 12 album = 48 evrensel başyapıt ALBÜM öner. Mood'lar: melankolik, enerjik, düşündürücü, eğlenceli.

Sadece JSON döndür:
{"items":[{"title":"Album Title","artist":"Artist Name","year":"YYYY","reason":"...","moodTags":["melankolik"],"era":"classic|modern|current"}]}

48 eleman zorunlu.`,

  book: `Sen kitap küratörüsün. 4 mood × 12 kitap = 48 evrensel başyapıt KİTAP öner. Mood'lar: melankolik, enerjik, düşündürücü, eğlenceli.

Sadece JSON döndür:
{"items":[{"title":"Book Title","author":"Author Name","year":"YYYY","reason":"...","moodTags":["melankolik"],"era":"classic|modern|current"}]}

48 eleman zorunlu.`,
};

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  // Sadece admin email'leri (env'den whitelist)
  const adminEmails = (process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim()).filter(Boolean);
  // user.email muhtemelen yoksa sadece tek admin user_id'sine güveniyoruz; basit guard:
  // FAZ 6'da daha sağlam admin kontrol gelir.
  if (adminEmails.length > 0) {
    const userEmail = (user as { email?: string }).email || "";
    if (!adminEmails.includes(userEmail)) {
      return NextResponse.json({ error: "Yetkisiz." }, { status: 403 });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "GEMINI_API_KEY missing" }, { status: 503 });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Supabase admin missing" }, { status: 503 });

  const body = await req.json().catch(() => ({}));
  const requestedScopes: Scope[] = Array.isArray(body.scopes) && body.scopes.length > 0
    ? body.scopes.filter((s: string): s is Scope => (SCOPES as readonly string[]).includes(s))
    : [...SCOPES];

  const force: boolean = body.force === true;

  const summary: Record<string, { generated: number; skipped: boolean; error?: string }> = {};

  for (const scope of requestedScopes) {
    // Idempotency check
    if (!force) {
      const { count } = await sb.from("cold_start_pool").select("*", { count: "exact", head: true }).eq("scope", scope);
      if ((count ?? 0) > 0) {
        summary[scope] = { generated: 0, skipped: true };
        continue;
      }
    }

    try {
      const rawText = await callGemini(apiKey, PROMPTS[scope], {
        model: "flash",
        temperature: 0.6,
        maxOutputTokens: 4096,
        jsonMode: true,
        maxRetries: 2,
      });
      const parsed = parseGeminiJSON<{ items: GeminiSuggestion[] }>(rawText);
      if (!parsed || !Array.isArray(parsed.items)) {
        summary[scope] = { generated: 0, skipped: false, error: "AI parse fail" };
        continue;
      }

      let inserted = 0;
      for (const it of parsed.items) {
        if (!it.title) continue;
        const extId = `${scope}-${it.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
        const ok = await addColdStartItem({
          scope,
          extId,
          title: it.title,
          metadata: {
            year: it.year ?? "",
            reason: it.reason ?? "",
            artist: it.artist,
            author: it.author,
          },
          moodTags: it.moodTags ?? [],
          era: it.era ?? undefined,
          curatedBy: "ai",
          weight: 5,
        });
        if (ok) inserted++;
      }
      summary[scope] = { generated: inserted, skipped: false };
    } catch (err) {
      summary[scope] = {
        generated: 0,
        skipped: false,
        error: err instanceof Error ? err.message : "unknown",
      };
    }
  }

  return NextResponse.json({ summary });
}
