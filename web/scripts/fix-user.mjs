#!/usr/bin/env node
/**
 * fix-user.mjs — Kullanıcı sinyal eksikliklerini DIREKT Supabase + API'lerle düzeltir.
 *
 * Kullanım:
 *   cd web
 *   node scripts/fix-user.mjs batuhanakbas33@gmail.com
 *   node scripts/fix-user.mjs <email> --skip-dna
 *   node scripts/fix-user.mjs <email> --only=backfill,profile
 *   node scripts/fix-user.mjs <email> --dry-run
 *   node scripts/fix-user.mjs <email> --yes            # DNA confirm atla
 *   node scripts/fix-user.mjs <email> --also-series    # DNA'yı dizilere de uygula
 *
 * Adımlar:
 *   STEP 1 — backfill  : External metadata (IMDB, TMDB vote, genres)
 *   STEP 2 — dna       : Gemini DNA batch analizi (opsiyonel, maliyet ~$0.50)
 *   STEP 3 — embed     : Gemini text-embedding-004 (DNA'sı olanlar)
 *   STEP 4 — person    : Director + actor affinity recompute (TMDB credits)
 *   STEP 5 — profile   : user_profile_cache aggregate (4 scope)
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import readline from "node:readline";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, "..", ".env.local");

// ── .env.local yükle ──────────────────────────────────────────────────────────
try {
  const envText = readFileSync(envPath, "utf8");
  for (const line of envText.split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const k = m[1];
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
} catch {
  console.error("⚠️  .env.local bulunamadı:", envPath);
  process.exit(1);
}

// ── Args ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const emailArg = args.find((a) => !a.startsWith("--"));
const skipDna = args.includes("--skip-dna");
const dryRun = args.includes("--dry-run");
const yesFlag = args.includes("--yes");
const alsoSeries = args.includes("--also-series");

const onlyArg = args.find((a) => a.startsWith("--only="));
const onlySteps = onlyArg
  ? new Set(onlyArg.replace("--only=", "").split(",").map((s) => s.trim()))
  : null;

function shouldRun(step) {
  if (!onlySteps) return true;
  return onlySteps.has(step);
}

if (!emailArg) {
  console.error(
    "Kullanım: node scripts/fix-user.mjs <email> [--skip-dna] [--only=backfill,dna,embed,person,profile] [--dry-run] [--yes] [--also-series]"
  );
  process.exit(1);
}

// ── Env ───────────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TMDB_KEY = process.env.TMDB_API_KEY ?? process.env.NEXT_PUBLIC_TMDB_API_KEY;
const OMDB_KEY = process.env.OMDB_API_KEY;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("⚠️  SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik (.env.local)");
  process.exit(1);
}

// ── Supabase admin client ─────────────────────────────────────────────────────
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ── Süre yardımcısı ───────────────────────────────────────────────────────────
function elapsed(start) {
  const ms = Date.now() - start;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ── Email → userId ────────────────────────────────────────────────────────────
let userId = emailArg;
if (emailArg.includes("@")) {
  const { data, error } = await sb.auth.admin.listUsers();
  if (error) {
    console.error("auth.admin.listUsers hatası:", error.message);
    process.exit(1);
  }
  const u = data.users.find((x) => x.email === emailArg);
  if (!u) {
    console.error(`Kullanıcı bulunamadı: ${emailArg}`);
    process.exit(1);
  }
  userId = u.id;
  console.log(`✓ User resolved: ${emailArg} → ${userId}\n`);
}

if (dryRun) console.log("🔍 DRY-RUN modu — hiçbir şey yazılmayacak\n");

// ── Hata özeti ────────────────────────────────────────────────────────────────
const stepErrors = [];

// ── Batch runner (Promise.allSettled ile paralel) ─────────────────────────────
async function runBatches(items, batchSize, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const settled = await Promise.allSettled(batch.map(fn));
    results.push(...settled);
  }
  return results;
}

// ── Sleep ─────────────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Interactive confirm ───────────────────────────────────────────────────────
async function confirm(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim().toLowerCase() === "y");
    });
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 1 — External Backfill (TMDB vote, OMDb rating, genres)
// ══════════════════════════════════════════════════════════════════════════════

async function step1Backfill() {
  console.log("━━━ STEP 1: External metadata backfill ━━━");
  if (!TMDB_KEY) {
    console.log("  ⚠️  TMDB_API_KEY eksik — adım atlandı.");
    stepErrors.push("backfill: TMDB_API_KEY eksik");
    return;
  }
  const stepStart = Date.now();

  async function backfillScope(scope) {
    const table = scope;
    const tmdbType = scope === "movies" ? "movie" : "tv";
    // series table doesn't have imdb_rating/metascore columns
    const hasImdb = scope === "movies";
    const selectCols = hasImdb
      ? "id, tmdb_id, title, imdb_rating, tmdb_vote_average, genres, year"
      : "id, tmdb_id, title, tmdb_vote_average, genres";

    const { data: items, error } = await sb
      .from(table)
      .select(selectCols)
      .eq("user_id", userId)
      .limit(2000);

    if (error) {
      console.log(`  ❌ [${scope}] Supabase sorgu hatası: ${error.message}`);
      stepErrors.push(`backfill/${scope}: ${error.message}`);
      return;
    }

    const needsBackfill = (items ?? []).filter(
      (m) =>
        (hasImdb && m.imdb_rating == null) ||
        m.tmdb_vote_average == null ||
        m.genres == null ||
        (Array.isArray(m.genres) && m.genres.length === 0)
    );

    console.log(`  [${scope}] Toplam: ${items?.length ?? 0}, backfill gereken: ${needsBackfill.length}`);
    if (needsBackfill.length === 0) {
      console.log(`  ✅ [${scope}] Tüm kayıtlar eksiksiz.`);
      return;
    }
    if (dryRun) {
      console.log(`  [DRY-RUN] ${needsBackfill.length} kayıt güncellenecekti.`);
      return;
    }

    let done = 0;
    let failed = 0;
    let firstError = null;

    async function processItem(item) {
      try {
        const tmdbUrl = `https://api.themoviedb.org/3/${tmdbType}/${item.tmdb_id}?language=en-US&append_to_response=external_ids&api_key=${TMDB_KEY}`;
        const tmdbRes = await fetch(tmdbUrl);
        if (!tmdbRes.ok) throw new Error(`TMDB HTTP ${tmdbRes.status}`);
        const tmdb = await tmdbRes.json();

        const genres = (tmdb.genres ?? []).map((g) => g.name).filter(Boolean);
        const tmdbVote = tmdb.vote_average ?? null;
        const imdbId = tmdb.external_ids?.imdb_id ?? tmdb.imdb_id ?? null;

        let imdbRating = null;
        let metascore = null;

        if (OMDB_KEY && imdbId) {
          try {
            const omdbRes = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=${OMDB_KEY}`);
            if (omdbRes.ok) {
              const omdb = await omdbRes.json();
              const r = parseFloat(omdb.imdbRating);
              if (!isNaN(r)) imdbRating = r;
              const ms = parseInt(omdb.Metascore, 10);
              if (!isNaN(ms)) metascore = ms;
            }
          } catch {
            // OMDb opsiyonel — hata tolere
          }
        }

        const update = {};
        if (tmdbVote != null && item.tmdb_vote_average == null) update.tmdb_vote_average = tmdbVote;
        if (hasImdb && imdbRating != null && item.imdb_rating == null) update.imdb_rating = imdbRating;
        if (hasImdb && metascore != null) update.metascore = metascore;
        if (genres.length > 0 && (!Array.isArray(item.genres) || item.genres.length === 0)) {
          update.genres = genres;
        }

        if (Object.keys(update).length === 0) return;

        const { error: upsertErr } = await sb
          .from(table)
          .update(update)
          .eq("id", item.id);

        if (upsertErr) throw new Error(upsertErr.message);
        done++;
      } catch (err) {
        failed++;
        if (!firstError) firstError = err.message;
      }
    }

    // 8 paralel
    await runBatches(needsBackfill, 8, async (item) => {
      await processItem(item);
      if ((done + failed) % 25 === 0 && done + failed > 0) {
        process.stdout.write(`  [${scope}] Backfill: ${done + failed}/${needsBackfill.length} done\r`);
      }
    });

    process.stdout.write("\n");
    console.log(`  ✅ [${scope}] Backfill: ${done} güncellendi, ${failed} hata (${elapsed(stepStart)})`);
    if (firstError) console.log(`     Örnek hata: ${firstError}`);
    if (failed > 0) stepErrors.push(`backfill/${scope}: ${failed} item başarısız`);
  }

  await backfillScope("movies");
  await backfillScope("series");
  console.log(`  Süre: ${elapsed(stepStart)}\n`);
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 2 — DNA Batch Analiz (Gemini)
// ══════════════════════════════════════════════════════════════════════════════

// Kalibrasyon sabitlerini TS kaynak dosyasından port ettik
const DNA_ANCHORS = `KALİBRASYON ÇIPALARI (mutlak referans, tüm filmler/diziler bu skala):
- pacing (tempo): Tarkovsky/Stalker=1, Wes Anderson=4, Inception=7, John Wick=9, Mad Max Fury Road=10
- mood (duygusal ton: karanlık→aydınlık): Requiem for a Dream=1, Whiplash=3, Eternal Sunshine=5, La La Land=7, Paddington=9
- complexity (anlatı katmanı): Fast & Furious=2, Marvel ortalama=4, Inception=9, Memento=10, Mulholland Drive=10
- visuality (sinematografi yoğunluğu): Sıradan TV filmi=2, Marvel ortalama=5, Dune=8, Blade Runner 2049/Roma/Tree of Life=10
- dialogueDensity (diyalog yoğunluğu): Mad Max Fury Road=2, Tarkovsky/Stalker=3, Inception=6, My Dinner with Andre=9, Whiplash=7
- narrativeLinearity (anlatı doğrusallığı: doğrusal→doğrusal olmayan): Memento=1, Pulp Fiction=2, Inception=3, La La Land=7, Mad Max Fury Road=7, Tarkovsky/Stalker=2
- emotionalIntensity (duygusal yoğunluk): La La Land=5, Inception=8, Whiplash=9, Tarkovsky/Stalker=9, Mad Max Fury Road=7
- realismLevel (gerçekçilik: sürreal/fantastik→naturalist): Tarkovsky/Stalker=6, Inception=4, Mad Max Fury Road=5, Whiplash=8, Paddington=3

ÖNEMLİ: Ortalama ticari film için **tüm eksenler 4-6 arası** olmalı. 8+ veya 2- sadece gerçekten ekstrem filmler için. Yeni 4 eksen (dialogueDensity, narrativeLinearity, emotionalIntensity, realismLevel) opsiyonel — sadece emin olduğunuzda değer ver.`;

const DNA_TAG_RULES = `ETİKET KURALLARI (atmosphere / themes / cinematography):
- Her alan **max 3 etiket**, ama ZORUNLU DEĞİL. Emin değilsen 1-2 ver, hatta boş bırak.
- "Drama", "Gerilim", "Aksiyon", "Aşk", "Aile" gibi YAYGIN kelimeler YAZMA — bunlar her şeye uyar, sinyal değer.
- Sadece **özgün ve ayırt edici** etiketler ver: "Klaustrofobik", "Sıfır Yerçekimi Sahneleri", "Tutku Travması", "Cyberpunk Estetiği" vb.
- Her etiket 1-3 kelime, Türkçe (özel terimler dışında).

SAYISAL EKSEN SINIRLARI (yeni eksenler için ihlal uyarısı):
- dialogueDensity > 8 ise bu film/dizi gerçekten diyalog-ağırlıklı olmalı — aksiyon/sessiz filmlere 8+ verme.
- narrativeLinearity < 3 ise film/dizi gerçekten doğrusal olmayan anlatıya sahip olmalı — kronolojik filmlere 3- verme.
- realismLevel > 7 ise film/dizi gerçekçi/naturalist dünyada geçmeli — fantastik/sci-fi türüne 7+ verme.`;

const MOVIES_FEW_SHOT = `KALİBRE ÖRNEKLER (bu filmlerin DNA'sı doğru — model çıktın bu standarda uymalı):

Film: "Inception" (2010), Yönetmen: Christopher Nolan, Tür: Sci-Fi/Heist
DNA: {"pacing":7,"mood":4,"complexity":9,"visuality":9,"atmosphere":["Dünya İçinde Dünya"],"themes":["Bilinçaltı","Gerçeklik Sorgusu"],"cinematography":["Sıfır Yerçekimi Sahneleri","Pratik Efektler"],"dialogueDensity":6,"narrativeLinearity":3,"emotionalIntensity":8,"realismLevel":4}

Film: "Whiplash" (2014), Yönetmen: Damien Chazelle, Tür: Drama/Music
DNA: {"pacing":8,"mood":3,"complexity":6,"visuality":7,"atmosphere":["Klaustrofobik"],"themes":["Tutku Travması","Mentörlük Karanlığı"],"cinematography":["Yakın Plan Yüzler","Müzikal Montaj"],"dialogueDensity":7,"narrativeLinearity":7,"emotionalIntensity":9,"realismLevel":8}

Film: "La La Land" (2016), Yönetmen: Damien Chazelle, Tür: Musical/Romance
DNA: {"pacing":6,"mood":7,"complexity":5,"visuality":9,"atmosphere":["Nostaljik Romantizm"],"themes":["Hayaller vs Aşk"],"cinematography":["Tek Plan Dans","CinemaScope Renkler"],"dialogueDensity":5,"narrativeLinearity":7,"emotionalIntensity":5,"realismLevel":5}

Film: "John Wick" (2014), Yönetmen: Chad Stahelski, Tür: Action
DNA: {"pacing":9,"mood":3,"complexity":3,"visuality":8,"atmosphere":["Stilize Yeraltı"],"themes":["İntikam Ritüeli"],"cinematography":["Uzun Plan Aksiyon","Neon Palet"],"dialogueDensity":2,"narrativeLinearity":8,"emotionalIntensity":7,"realismLevel":5}

Film: "Marvel Avengers (ortalama)", Yönetmen: Joss Whedon vb, Tür: Superhero
DNA: {"pacing":7,"mood":6,"complexity":4,"visuality":5,"atmosphere":[],"themes":["Kahramanlık"],"cinematography":["CGI Set Parça"],"dialogueDensity":5,"narrativeLinearity":7,"emotionalIntensity":6,"realismLevel":4}`;

const SERIES_FEW_SHOT = `KALİBRE ÖRNEKLER (bu dizilerin DNA'sı doğru — model çıktın bu standarda uymalı):

Dizi: "Breaking Bad" (2008), Yaratıcı: Vince Gilligan, Tür: Crime Drama
DNA: {"pacing":6,"mood":2,"complexity":8,"visuality":7,"atmosphere":["Çöl Noir"],"themes":["Ahlaki Çöküş","Aile Riski"],"cinematography":["Geniş Çöl Çerçeveleri","Subjektif POV"],"dialogueDensity":6,"narrativeLinearity":7,"emotionalIntensity":8,"realismLevel":7}

Dizi: "Atlanta" (2016), Yaratıcı: Donald Glover, Tür: Comedy Drama
DNA: {"pacing":4,"mood":5,"complexity":8,"visuality":7,"atmosphere":["Sürreal Gündelik"],"themes":["Kimlik Politikası","Sınıf Gözlemi"],"cinematography":["Uzun Sessiz Planlar"],"dialogueDensity":6,"narrativeLinearity":4,"emotionalIntensity":6,"realismLevel":5}

Dizi: "Arcane" (2021), Yaratıcı: Riot, Tür: Animation/Fantasy
DNA: {"pacing":7,"mood":4,"complexity":7,"visuality":10,"atmosphere":["Steampunk Distopya"],"themes":["Sınıf Çatışması","Kardeşlik"],"cinematography":["Karma Animasyon Stili","El Boyaması Doku"],"dialogueDensity":5,"narrativeLinearity":6,"emotionalIntensity":8,"realismLevel":2}

Dizi: "Friends" (1994), Yaratıcı: Crane/Kauffman, Tür: Sitcom
DNA: {"pacing":6,"mood":8,"complexity":2,"visuality":3,"atmosphere":[],"themes":["Şehirde Arkadaşlık"],"cinematography":["Multi-Cam Stüdyo"],"dialogueDensity":8,"narrativeLinearity":9,"emotionalIntensity":3,"realismLevel":7}`;

function clampDna(d) {
  const clamp = (v, def) => (typeof v === "number" ? Math.max(0, Math.min(10, v)) : def);
  return {
    pacing: clamp(d.pacing, 5),
    mood: clamp(d.mood, 5),
    complexity: clamp(d.complexity, 5),
    visuality: clamp(d.visuality, 5),
    atmosphere: Array.isArray(d.atmosphere) ? d.atmosphere.slice(0, 3) : [],
    themes: Array.isArray(d.themes) ? d.themes.slice(0, 3) : [],
    cinematography: Array.isArray(d.cinematography) ? d.cinematography.slice(0, 3) : [],
    ...(typeof d.dialogueDensity === "number" ? { dialogueDensity: clamp(d.dialogueDensity, undefined) } : {}),
    ...(typeof d.narrativeLinearity === "number" ? { narrativeLinearity: clamp(d.narrativeLinearity, undefined) } : {}),
    ...(typeof d.emotionalIntensity === "number" ? { emotionalIntensity: clamp(d.emotionalIntensity, undefined) } : {}),
    ...(typeof d.realismLevel === "number" ? { realismLevel: clamp(d.realismLevel, undefined) } : {}),
  };
}

function parseGeminiJSON(raw) {
  if (!raw) return null;
  // Remove markdown code blocks if any
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  // Find first { or [
  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function callGeminiRaw(prompt, model = "gemini-2.5-flash-lite") {
  if (!GEMINI_KEY) throw new Error("GEMINI_API_KEY eksik");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`;
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 8192 },
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (res.status === 429) throw new Error("QUOTA_EXHAUSTED");
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function analyzeDnaBatch(scope, items) {
  // items: [{tmdbId, title}]
  const label = scope === "movie" ? "film" : "dizi";
  const labelPlural = scope === "movie" ? "FİLMLER" : "DİZİLER";
  const fewShot = scope === "movie" ? MOVIES_FEW_SHOT : SERIES_FEW_SHOT;

  const itemsBlock = items
    .map((item, idx) => {
      const l = scope === "movie" ? "Film" : "Dizi";
      return `${l} #${idx + 1} — tmdbId: ${item.tmdbId}\nBaşlık: "${item.title}"`;
    })
    .join("\n\n---\n\n");

  const prompt = `Sen kıdemli bir sinema eleştirmeni ve ${label} analistisin. Aşağıdaki ${items.length} ${label}in DNA'sını TEK SEFERDE analiz et.

${DNA_ANCHORS}

${DNA_TAG_RULES}

${fewShot}

ŞİMDİ ANALİZ EDİLECEK ${labelPlural} (toplam ${items.length} adet — her biri için ayrı bir DNA döndür, tmdbId ile eşleştir):

${itemsBlock}

ÇIKTI FORMATI — sadece tek satır geçerli JSON, başka açıklama yok:
{"results":[{"tmdbId":<id1>,"dna":{"pacing":<0-10>,"mood":<0-10>,"complexity":<0-10>,"visuality":<0-10>,"atmosphere":[<0-3 etiket>],"themes":[<0-3 etiket>],"cinematography":[<0-3 etiket>]}},...]}

KURALLAR:
- TAM olarak ${items.length} eleman olmalı.
- tmdbId'ler yukarıdaki sıralamada KORUNMUŞ olarak gelmeli.
- Markdown, code block, yorum YAZMA.`;

  const rawText = await callGeminiRaw(prompt, "gemini-2.5-flash-lite");
  const parsed = parseGeminiJSON(rawText);

  const dnas = {};
  const failedIds = [];
  const requestedIds = new Set(items.map((i) => i.tmdbId));

  if (parsed && Array.isArray(parsed.results)) {
    for (const r of parsed.results) {
      if (typeof r.tmdbId !== "number" || !requestedIds.has(r.tmdbId)) continue;
      if (!r.dna || typeof r.dna !== "object") {
        failedIds.push(r.tmdbId);
        continue;
      }
      dnas[r.tmdbId] = clampDna(r.dna);
    }
    for (const id of requestedIds) {
      if (!(id in dnas) && !failedIds.includes(id)) failedIds.push(id);
    }
  } else {
    items.forEach((i) => failedIds.push(i.tmdbId));
  }

  return { dnas, failedIds };
}

async function step2Dna() {
  console.log("━━━ STEP 2: DNA Batch Analiz ━━━");
  if (skipDna) {
    console.log("  Atlandı (--skip-dna)\n");
    return;
  }
  if (!GEMINI_KEY) {
    console.log("  ⚠️  GEMINI_API_KEY eksik — adım atlandı.");
    stepErrors.push("dna: GEMINI_API_KEY eksik");
    return;
  }
  const stepStart = Date.now();

  async function dnaBatchForScope(scope) {
    const table = scope;
    const tmdbType = scope === "movies" ? "movie" : "series";

    const { data: items, error } = await sb
      .from(table)
      .select("id, tmdb_id, title")
      .eq("user_id", userId)
      .is("dna", null)
      .limit(500);

    if (error) {
      console.log(`  ❌ [${scope}] Supabase hatası: ${error.message}`);
      stepErrors.push(`dna/${scope}: ${error.message}`);
      return;
    }

    const needsDna = (items ?? []).filter((m) => m.tmdb_id);
    console.log(`  [${scope}] DNA eksik: ${needsDna.length} kayıt`);
    if (needsDna.length === 0) {
      console.log(`  ✅ [${scope}] DNA tamamlanmış.`);
      return;
    }

    if (dryRun) {
      console.log(`  [DRY-RUN] ${needsDna.length} kayıt için DNA üretilecekti.`);
      return;
    }

    const BATCH_SIZE = 15;
    const batches = [];
    for (let i = 0; i < needsDna.length; i += BATCH_SIZE) {
      batches.push(needsDna.slice(i, i + BATCH_SIZE));
    }

    let totalDone = 0;
    let totalFailed = 0;
    let firstError = null;

    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      const batchItems = batch.map((m) => ({ tmdbId: m.tmdb_id, title: m.title }));

      try {
        const { dnas, failedIds } = await analyzeDnaBatch(tmdbType, batchItems);
        totalFailed += failedIds.length;

        // Persist DNAs
        const upserts = Object.entries(dnas).map(([tmdbIdStr, dna]) =>
          sb
            .from(table)
            .update({ dna, dna_version: 2 })
            .eq("user_id", userId)
            .eq("tmdb_id", Number(tmdbIdStr))
            .then(
              ({ error: e }) => {
                if (e) throw new Error(e.message);
                totalDone++;
              },
              (err) => {
                if (!firstError) firstError = err.message;
                totalFailed++;
              }
            )
        );
        await Promise.allSettled(upserts);
      } catch (err) {
        if (!firstError) firstError = err.message;
        totalFailed += batch.length;
        if (err.message === "QUOTA_EXHAUSTED") {
          console.log("\n  ❌ Gemini günlük kota doldu. Yarın tekrar deneyin.");
          break;
        }
      }

      console.log(`  [${scope}] DNA batch: ${bi + 1} / ${batches.length} done (${totalDone} başarılı, ${totalFailed} hata)`);
      if (bi < batches.length - 1) await sleep(2000);
    }

    console.log(`  ✅ [${scope}] DNA: ${totalDone} yazıldı, ${totalFailed} hata (${elapsed(stepStart)})`);
    if (firstError) console.log(`     Örnek hata: ${firstError}`);
    if (totalFailed > 0) stepErrors.push(`dna/${scope}: ${totalFailed} item başarısız`);
  }

  // Confirm maliyet uyarısı
  if (!yesFlag && !dryRun) {
    const { data: preview } = await sb
      .from("movies")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("dna", null);
    const count = preview ?? 0;
    console.log(`  ⚠️  ~${count} film için Gemini DNA analizi başlatılacak (~10-15dk, ~$0.50).`);
    const go = await confirm("  Devam? [y/N] ");
    if (!go) {
      console.log("  İptal edildi.\n");
      return;
    }
  }

  await dnaBatchForScope("movies");
  if (alsoSeries) await dnaBatchForScope("series");
  console.log(`  Süre: ${elapsed(stepStart)}\n`);
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 3 — Embedding Generation (Gemini text-embedding-004)
// ══════════════════════════════════════════════════════════════════════════════

async function step3Embed() {
  console.log("━━━ STEP 3: Embedding Generation ━━━");
  if (!GEMINI_KEY) {
    console.log("  ⚠️  GEMINI_API_KEY eksik — adım atlandı.");
    stepErrors.push("embed: GEMINI_API_KEY eksik");
    return;
  }
  const stepStart = Date.now();

  // Movies with DNA
  const { data: moviesWithDna, error: mErr } = await sb
    .from("movies")
    .select("tmdb_id, title, dna")
    .eq("user_id", userId)
    .not("dna", "is", null);

  if (mErr) {
    console.log(`  ❌ Supabase sorgu hatası: ${mErr.message}`);
    stepErrors.push(`embed: ${mErr.message}`);
    return;
  }

  const allTmdbIds = (moviesWithDna ?? []).map((m) => String(m.tmdb_id));
  console.log(`  DNA'lı movie: ${allTmdbIds.length}`);

  if (allTmdbIds.length === 0) {
    console.log("  DNA'lı film yok — embed atlandı.\n");
    return;
  }

  // Mevcut embeddings
  const { data: existingEmb } = await sb
    .from("embeddings")
    .select("external_id")
    .eq("scope", "movie")
    .in("external_id", allTmdbIds);

  const existingSet = new Set((existingEmb ?? []).map((e) => e.external_id));
  const missing = (moviesWithDna ?? []).filter((m) => !existingSet.has(String(m.tmdb_id)));

  console.log(`  Embedding eksik: ${missing.length}`);
  if (missing.length === 0) {
    console.log("  ✅ Tüm embeddingler mevcut.\n");
    return;
  }
  if (dryRun) {
    console.log(`  [DRY-RUN] ${missing.length} embedding üretilecekti.\n`);
    return;
  }

  let done = 0;
  let failed = 0;
  let firstError = null;

  async function embedItem(movie) {
    const dna = movie.dna ?? {};
    const text = [
      `title: ${movie.title}`,
      `pacing: ${dna.pacing ?? ""}`,
      `mood: ${dna.mood ?? ""}`,
      `complexity: ${dna.complexity ?? ""}`,
      `visuality: ${dna.visuality ?? ""}`,
      `atmosphere: ${(dna.atmosphere ?? []).join(", ")}`,
      `themes: ${(dna.themes ?? []).join(", ")}`,
      `cinematography: ${(dna.cinematography ?? []).join(", ")}`,
    ]
      .filter((s) => !s.endsWith(": "))
      .join(" | ");

    // gemini-embedding-001 default 3072 dim, tablo vector(768), outputDimensionality ile küçült
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_KEY}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: { parts: [{ text }] }, outputDimensionality: 768 }),
    });
    if (!res.ok) throw new Error(`Gemini embed HTTP ${res.status}: ${await res.text().catch(() => "")}`);
    const data = await res.json();
    const vector = data?.embedding?.values;
    if (!Array.isArray(vector) || vector.length === 0) throw new Error("Boş embedding");

    // Schema: PK (scope, ext_id), model_version (not version), created_at default (no updated_at)
    const { error: upsertErr } = await sb.from("embeddings").upsert(
      {
        scope: "movie",
        ext_id: String(movie.tmdb_id),
        embedding: vector,
        model_version: "gemini-embedding-001-768",
        text_used: text,
      },
      { onConflict: "scope,ext_id" }
    );
    if (upsertErr) throw new Error(upsertErr.message);
    done++;
  }

  // 25 paralel batch
  await runBatches(missing, 25, async (movie) => {
    try {
      await embedItem(movie);
    } catch (err) {
      failed++;
      if (!firstError) firstError = err.message;
    }
    if ((done + failed) % 25 === 0 && done + failed > 0) {
      process.stdout.write(`  Embed: ${done + failed}/${missing.length} done\r`);
    }
  });

  process.stdout.write("\n");
  console.log(`  ✅ Embedding: ${done} yazıldı, ${failed} hata (${elapsed(stepStart)})`);
  if (firstError) console.log(`     Örnek hata: ${firstError}`);
  if (failed > 0) stepErrors.push(`embed: ${failed} item başarısız`);
  console.log();
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 4 — Person Affinity Recompute
// ══════════════════════════════════════════════════════════════════════════════

async function step4Person() {
  console.log("━━━ STEP 4: Person Affinity Recompute ━━━");
  if (!TMDB_KEY) {
    console.log("  ⚠️  TMDB_API_KEY eksik — adım atlandı.");
    stepErrors.push("person: TMDB_API_KEY eksik");
    return;
  }
  const stepStart = Date.now();

  // Movies with rating
  const { data: ratedMovies, error } = await sb
    .from("movies")
    .select("tmdb_id, title, rating")
    .eq("user_id", userId)
    .not("rating", "is", null);

  if (error) {
    console.log(`  ❌ Supabase hatası: ${error.message}`);
    stepErrors.push(`person: ${error.message}`);
    return;
  }

  const movies = (ratedMovies ?? []).filter((m) => m.tmdb_id && typeof m.rating === "number");
  console.log(`  Rating'li movie: ${movies.length}`);

  if (movies.length === 0) {
    console.log("  Rating'li film yok — person affinity atlandı.\n");
    return;
  }

  // TMDB credits cache (in-memory)
  const creditsCache = new Map();

  async function getTmdbCredits(tmdbId) {
    if (creditsCache.has(tmdbId)) return creditsCache.get(tmdbId);
    try {
      const res = await fetch(
        `https://api.themoviedb.org/3/movie/${tmdbId}/credits?api_key=${TMDB_KEY}`
      );
      if (!res.ok) return null;
      const data = await res.json();
      creditsCache.set(tmdbId, data);
      return data;
    } catch {
      return null;
    }
  }

  // Aggregation maps: personId → {name, rating_sum, count, type}
  const directors = new Map(); // extId → {name, totalScore, count}
  const actors = new Map();

  async function processCredits(movie) {
    const credits = await getTmdbCredits(movie.tmdb_id);
    if (!credits) return;

    const rating = movie.rating;
    const score = rating - 5; // -5..+5 shift

    // Director
    const crew = credits.crew ?? [];
    const director = crew.find((c) => c.department === "Directing" && c.job === "Director");
    if (director) {
      const key = String(director.id);
      const entry = directors.get(key) ?? { name: director.name, totalScore: 0, count: 0 };
      entry.totalScore += score;
      entry.count += 1;
      directors.set(key, entry);
    }

    // Top 5 cast
    const cast = (credits.cast ?? []).slice(0, 5);
    for (const member of cast) {
      const key = String(member.id);
      const entry = actors.get(key) ?? { name: member.name, totalScore: 0, count: 0 };
      entry.totalScore += score;
      entry.count += 1;
      actors.set(key, entry);
    }
  }

  // Fetch credits with concurrency 8
  let fetched = 0;
  let firstError = null;
  await runBatches(movies, 8, async (movie) => {
    try {
      await processCredits(movie);
      fetched++;
    } catch (err) {
      if (!firstError) firstError = err.message;
    }
    if (fetched % 25 === 0 && fetched > 0) {
      process.stdout.write(`  Credits: ${fetched}/${movies.length} done\r`);
    }
  });
  process.stdout.write("\n");

  if (dryRun) {
    console.log(`  [DRY-RUN] ${directors.size} director, ${actors.size} actor için affinity yazılacaktı.\n`);
    return;
  }

  // Upsert affinities
  let upsertDone = 0;
  let upsertFailed = 0;

  async function upsertAffinity(personType, extId, name, entry) {
    // FIX v2: confidence-weighted mean (mean * sqrt(count))
    // Bandit-style: çok izlenen + yüksek puanlı director → güçlü sinyal.
    // Örnek:
    //   1 film rating=10 mean=5 count=1 → 5 * 1 = 5.0
    //   6 film mean=3.67 (Villeneuve)   → 3.67 * 2.45 = 8.99
    //   9 film mean=2.89 (Nolan)        → 2.89 * 3 = 8.67
    //   5 film rating=10 mean=5         → 5 * 2.24 = 11.18  (gerçek favori)
    const meanShift = entry.count > 0 ? entry.totalScore / entry.count : 0;
    const affinityScore = meanShift * Math.sqrt(entry.count);
    try {
      const { error: e } = await sb.from("user_person_affinity").upsert(
        {
          user_id: userId,
          person_type: personType,
          ext_id: extId,
          affinity_score: affinityScore,
          interaction_count: entry.count,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,person_type,ext_id" }
      );
      if (e) throw new Error(e.message);
      upsertDone++;
    } catch (err) {
      upsertFailed++;
      if (!firstError) firstError = err.message;
    }
  }

  const affinityTasks = [
    ...Array.from(directors.entries()).map(([extId, entry]) => () =>
      upsertAffinity("director", extId, entry.name, entry)
    ),
    ...Array.from(actors.entries()).map(([extId, entry]) => () =>
      upsertAffinity("actor", extId, entry.name, entry)
    ),
  ];

  // Run upserts in batches of 20
  await runBatches(affinityTasks, 20, (fn) => fn());

  console.log(
    `  ✅ Person affinity: ${directors.size} director, ${actors.size} actor → ${upsertDone} upsert, ${upsertFailed} hata (${elapsed(stepStart)})`
  );
  if (firstError) console.log(`     Örnek hata: ${firstError}`);
  if (upsertFailed > 0) stepErrors.push(`person: ${upsertFailed} upsert başarısız`);
  console.log();
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 5 — Profile Aggregate Cache Refresh
// ══════════════════════════════════════════════════════════════════════════════

async function step5Profile() {
  console.log("━━━ STEP 5: Profile Aggregate Cache Refresh ━━━");
  const stepStart = Date.now();

  // Letterboxd stats (movies scope)
  async function computeLetterboxdStats() {
    const { data, error } = await sb
      .from("movies")
      .select("rating, year, genres")
      .eq("user_id", userId)
      .not("rating", "is", null);

    if (error || !data) return null;

    const totalRatings = data.length;
    const avgRating = totalRatings
      ? data.reduce((s, r) => s + (r.rating ?? 0), 0) / totalRatings
      : 0;

    const genreCount = new Map();
    data.forEach((r) => {
      (r.genres ?? []).forEach((g) => genreCount.set(g, (genreCount.get(g) ?? 0) + 1));
    });
    const topGenres = [...genreCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([g]) => g);

    const decadeCount = new Map();
    data.forEach((r) => {
      const y = r.year;
      if (!y) return;
      const decade = `${Math.floor(y / 10) * 10}s`;
      decadeCount.set(decade, (decadeCount.get(decade) ?? 0) + 1);
    });
    const decadeDistribution = Object.fromEntries(decadeCount.entries());

    return { totalRatings, avgRating, topGenres, decadeDistribution };
  }

  // Compute aggregate DNA (field-wise average over DNA'd movies)
  async function computeAggregateDna(scope) {
    const table = scope === "movies" || scope === "cross-domain" ? "movies" : scope;
    const { data, error } = await sb
      .from(table)
      .select("dna, rating")
      .eq("user_id", userId)
      .not("dna", "is", null);

    if (error || !data || data.length === 0) return null;

    const fields = ["pacing", "mood", "complexity", "visuality", "dialogueDensity", "narrativeLinearity", "emotionalIntensity", "realismLevel"];
    const tagFields = ["atmosphere", "themes", "cinematography"];
    const sums = {};
    const counts = {};
    const tagFreq = { atmosphere: new Map(), themes: new Map(), cinematography: new Map() };

    for (const row of data) {
      const dna = row.dna;
      if (!dna || typeof dna !== "object") continue;
      const w = typeof row.rating === "number" ? Math.max(1, row.rating / 10) : 0.5;

      for (const f of fields) {
        if (typeof dna[f] === "number") {
          sums[f] = (sums[f] ?? 0) + dna[f] * w;
          counts[f] = (counts[f] ?? 0) + w;
        }
      }
      for (const tf of tagFields) {
        if (Array.isArray(dna[tf])) {
          for (const tag of dna[tf]) {
            if (typeof tag === "string" && tag.trim()) {
              tagFreq[tf].set(tag, (tagFreq[tf].get(tag) ?? 0) + w);
            }
          }
        }
      }
    }

    const aggregateDna = {};
    for (const f of fields) {
      if (counts[f]) aggregateDna[f] = +(sums[f] / counts[f]).toFixed(2);
    }

    const topTags = (map, n) =>
      [...map.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([t]) => t);

    // Merge all tags into a flat tags array (atmosphere + themes + cinematography)
    const allTagsSorted = [
      ...tagFreq.atmosphere.entries(),
      ...tagFreq.themes.entries(),
      ...tagFreq.cinematography.entries(),
    ]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([t]) => t);

    aggregateDna.tags = allTagsSorted;

    return {
      aggregateDna,
      dominantTags: {
        atmosphere: topTags(tagFreq.atmosphere, 5),
        themes: topTags(tagFreq.themes, 5),
        cinematography: topTags(tagFreq.cinematography, 5),
      },
    };
  }

  // Radar axes from aggregateDna
  function dnaToRadarAxes(dna) {
    if (!dna) return null;
    return {
      pacing: dna.pacing ?? 5,
      mood: dna.mood ?? 5,
      complexity: dna.complexity ?? 5,
      visuality: dna.visuality ?? 5,
      dialogueDensity: dna.dialogueDensity ?? 5,
      narrativeLinearity: dna.narrativeLinearity ?? 5,
      emotionalIntensity: dna.emotionalIntensity ?? 5,
      realismLevel: dna.realismLevel ?? 5,
    };
  }

  // Top persons from user_person_affinity
  async function getTopPersons(personType, limit = 8) {
    const { data, error } = await sb
      .from("user_person_affinity")
      .select("ext_id, affinity_score, interaction_count")
      .eq("user_id", userId)
      .eq("person_type", personType)
      .order("affinity_score", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map((d) => ({
      extId: d.ext_id,
      name: d.ext_id, // name not in affinity table
      affinityScore: d.affinity_score,
      workCount: d.interaction_count,
    }));
  }

  const scopes = ["movies", "series", "music", "cross-domain"];
  let upsertDone = 0;
  let firstError = null;

  for (const scope of scopes) {
    try {
      let aggregateDna = null;
      let radarAxes = null;
      let dominantTags = { atmosphere: [], themes: [], cinematography: [] };
      let letterboxdStats = null;
      let topDirectors = [];
      let topActors = [];

      // Only compute for movie-related scopes (series/music/cross-domain get minimal payload)
      if (scope === "movies" || scope === "cross-domain") {
        const dnaResult = await computeAggregateDna(scope);
        if (dnaResult) {
          aggregateDna = dnaResult.aggregateDna;
          radarAxes = dnaToRadarAxes(aggregateDna);
          dominantTags = dnaResult.dominantTags;
        }
        if (scope === "movies") {
          letterboxdStats = await computeLetterboxdStats();
        }
        topDirectors = await getTopPersons("director", 8);
        topActors = await getTopPersons("actor", 8);
      }

      // Taste statement (simple template, no Gemini call)
      let tasteStatement = null;
      if (dominantTags.themes.length > 0 || dominantTags.atmosphere.length > 0) {
        const theme = dominantTags.themes[0] ?? dominantTags.atmosphere[0] ?? "";
        const atm = dominantTags.atmosphere[0] ?? dominantTags.themes[0] ?? "";
        tasteStatement = `Sen ${theme} ve ${atm} ağırlıklı içerik seven biri.`;
      }

      // Schema (migration 0016): partial/failures kolonu YOK — atla.
      const payload = {
        user_id: userId,
        scope,
        computed_at: new Date().toISOString(),
        aggregate_dna: aggregateDna ?? null,
        radar_axes: radarAxes ?? null,
        top_directors: topDirectors,
        top_actors: topActors,
        letterboxd_stats: letterboxdStats ?? null,
        cross_domain_bridges: null,
        dominant_tags: dominantTags,
        taste_statement: tasteStatement,
      };

      if (!dryRun) {
        const { error: upsertErr } = await sb
          .from("user_profile_cache")
          .upsert(payload, { onConflict: "user_id,scope" });
        if (upsertErr) throw new Error(upsertErr.message);
        upsertDone++;
        console.log(`  ✅ [${scope}] Cache yazıldı (aggregateDna=${aggregateDna ? "var" : "null"}, directors=${topDirectors.length}, actors=${topActors.length})`);
      } else {
        console.log(`  [DRY-RUN][${scope}] aggregateDna=${aggregateDna ? "var" : "null"}, directors=${topDirectors.length}, actors=${topActors.length}`);
      }
    } catch (err) {
      if (!firstError) firstError = err.message;
      console.log(`  ❌ [${scope}] Hata: ${err.message}`);
      stepErrors.push(`profile/${scope}: ${err.message}`);
    }
  }

  console.log(`  ✅ Profile cache: ${upsertDone}/4 scope yazıldı (${elapsed(stepStart)})`);
  if (firstError) console.log(`     Örnek hata: ${firstError}`);
  console.log();
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN
// ══════════════════════════════════════════════════════════════════════════════

const globalStart = Date.now();

try {
  if (shouldRun("backfill")) await step1Backfill();
  if (shouldRun("dna")) await step2Dna();
  if (shouldRun("embed")) await step3Embed();
  if (shouldRun("person")) await step4Person();
  if (shouldRun("profile")) await step5Profile();
} catch (err) {
  console.error("\n❌ Script beklenmedik hata:", err.message);
  stepErrors.push(`main: ${err.message}`);
}

// ── ÖZET ─────────────────────────────────────────────────────────────────────
console.log("━━━ ÖZET ━━━");
console.log(`  Toplam süre: ${elapsed(globalStart)}`);
if (stepErrors.length === 0) {
  console.log("  Tüm adımlar başarıyla tamamlandı.");
} else {
  console.log(`  Hatalar (${stepErrors.length} adet):`);
  for (const e of stepErrors) console.log(`    - ${e}`);
}
console.log(`\n  Bitince şunu çalıştır:`);
console.log(`    node scripts/diagnose-user.mjs ${emailArg}`);
console.log("");
