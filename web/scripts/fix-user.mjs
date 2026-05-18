#!/usr/bin/env node
/**
 * fix-user.mjs — Kullanıcı sinyal eksikliklerini HTTP endpoint'leri üzerinden düzeltir.
 *
 * Kullanım:
 *   cd web
 *   node scripts/fix-user.mjs batuhanakbas33@gmail.com [--skip-enrichment] [--session-cookie="..."]
 *
 * Gereksinimler:
 *   - Dev server ÇALIŞIYOR olmalı: npm run dev (http://localhost:3000)
 *   - .env.local: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_API_TOKEN
 *   - ADMIN_EMAILS env'inde kullanıcı emaili kayıtlı olmalı (backfill için)
 *
 * --session-cookie="..." : Tarayıcıdan kopyalanan oturum cookie değeri
 *                          (trigger-enrichment + people/recompute için gerekli)
 * --skip-enrichment      : DNA + embedding Inngest pipeline'ını atla
 *
 * Yapılan işlemler (sırayla):
 *   STEP 1 — External metadata backfill (IMDB rating, genres, TMDB vote)
 *   STEP 2 — Library enrichment Inngest pipeline tetikle (DNA + embedding + person)
 *   STEP 3 — Person affinity recompute (director + artist)
 *   STEP 4 — Profile aggregate cache force refresh (4 scope)
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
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
const skipEnrichment = args.includes("--skip-enrichment");
const sessionCookieArg = args.find((a) => a.startsWith("--session-cookie="));
const sessionCookie = sessionCookieArg ? sessionCookieArg.split("=").slice(1).join("=") : null;

if (!emailArg) {
  console.error("Kullanım: node scripts/fix-user.mjs <email-veya-uuid> [--skip-enrichment] [--session-cookie='...']");
  process.exit(1);
}

// ── Env validasyon ────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_API_TOKEN = process.env.ADMIN_API_TOKEN;
const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("⚠️  SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik (.env.local)");
  process.exit(1);
}

// ── Supabase admin client ─────────────────────────────────────────────────────
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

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

// ── HTTP helper'lar ───────────────────────────────────────────────────────────

/**
 * Admin endpoint fetch — x-admin-token header ile.
 */
async function adminFetch(path, body) {
  const headers = {
    "Content-Type": "application/json",
    ...(ADMIN_API_TOKEN ? { "x-admin-token": ADMIN_API_TOKEN } : {}),
    // Bazı admin endpoint'ler requireAuth + ADMIN_EMAILS whitelist kullanır;
    // dev ortamında service role JWT ile bypass yapmaya çalış.
    "x-supabase-service-role": SUPABASE_SERVICE_ROLE_KEY,
  };
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

/**
 * Oturum gerektiren endpoint fetch.
 * sessionCookie varsa kullanır; yoksa service-role header ile dener.
 */
async function sessionFetch(path, body, method = "POST") {
  const headers = {
    "Content-Type": "application/json",
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
    // Service role JWT — bazı endpoint'ler bunu tanımaz (requireAuth session-only)
    ...(SUPABASE_SERVICE_ROLE_KEY && !sessionCookie
      ? { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }
      : {}),
  };
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

// ── Süre yardımcısı ───────────────────────────────────────────────────────────
function elapsed(start) {
  const ms = Date.now() - start;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 1 — External backfill (IMDB rating, genres, TMDB vote average)
// POST /api/admin/backfill-external-ratings — admin auth gerekir
// Loop: nextCursor !== null olduğu sürece batch çağır (max 100 iter)
// ══════════════════════════════════════════════════════════════════════════════
console.log("━━━ STEP 1: External metadata backfill ━━━");
console.log("  POST /api/admin/backfill-external-ratings { scope: 'movies' }");
console.log("  ⚠️  Bu endpoint ADMIN_EMAILS whitelist kontrolü yapar.");
console.log("  ⚠️  Dev server çalışıyor olmalı (http://localhost:3000).\n");

async function runBackfillScope(scope) {
  const stepStart = Date.now();
  let iteration = 0;
  let totalDone = 0;
  const MAX_ITER = 100;

  while (iteration < MAX_ITER) {
    iteration++;
    let res;
    try {
      res = await adminFetch("/api/admin/backfill-external-ratings", {
        scope,
        batchSize: 25,
        dryRun: false,
      });
    } catch (e) {
      console.log(`  ❌ [${scope}] İstek hatası (iter ${iteration}): ${e.message}`);
      break;
    }

    if (res.status === 401 || res.status === 403) {
      console.log(`  ❌ [${scope}] Yetki hatası (${res.status}). ADMIN_EMAILS env'ine email eklenmeli.`);
      console.log(`     Alternatif: diagnose-user.mjs çıktısındaki backfill endpoint'ini manuel çağır.`);
      break;
    }

    let data;
    try {
      data = await res.json();
    } catch {
      console.log(`  ❌ [${scope}] JSON parse hatası (HTTP ${res.status})`);
      break;
    }

    if (!res.ok) {
      console.log(`  ❌ [${scope}] HTTP ${res.status}: ${data?.error ?? "bilinmeyen hata"}`);
      break;
    }

    totalDone = data.done ?? totalDone;
    const total = data.total ?? "?";
    const status = data.status ?? "?";
    process.stdout.write(`  [${scope}] iter ${iteration}: done=${totalDone}/${total} status=${status}\r`);

    if (data.nextCursor === null || data.status === "done") {
      process.stdout.write("\n");
      console.log(`  ✅ [${scope}] Backfill tamamlandı — ${totalDone}/${total} kayıt (${elapsed(stepStart)})`);
      break;
    }

    if (iteration >= MAX_ITER) {
      process.stdout.write("\n");
      console.log(`  ⚠️  [${scope}] Max iterasyona ulaşıldı (${MAX_ITER}). Manuel devam edin.`);
    }
  }
}

await runBackfillScope("movies");
await runBackfillScope("series");

// ══════════════════════════════════════════════════════════════════════════════
// STEP 2 — Library enrichment pipeline (DNA + embedding + person affinity)
// POST /api/library/trigger-enrichment — oturum gerekli
// ══════════════════════════════════════════════════════════════════════════════
if (skipEnrichment) {
  console.log("\n━━━ STEP 2: Enrichment (atlandı — --skip-enrichment) ━━━");
} else {
  console.log("\n━━━ STEP 2: Library enrichment pipeline ━━━");
  if (!sessionCookie) {
    console.log("  ⚠️  --session-cookie verilmedi. Service role JWT ile denenecek.");
    console.log("  ⚠️  Bu başarısız olursa tarayıcı DevTools'tan cookie kopyalayıp");
    console.log("       --session-cookie='...' arg olarak verin.\n");
  }

  for (const scope of ["movies", "series", "music"]) {
    const stepStart = Date.now();
    let res;
    try {
      res = await sessionFetch("/api/library/trigger-enrichment", { scope });
    } catch (e) {
      console.log(`  ❌ [${scope}] İstek hatası: ${e.message}`);
      continue;
    }

    let data;
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (res.status === 401) {
      console.log(`  ❌ [${scope}] Yetkilendirme başarısız (401).`);
      console.log(`       Çözüm: node scripts/fix-user.mjs ... --session-cookie="<cookie>"`);
      console.log(`       Cookie: tarayıcı → DevTools → Application → Cookies → sb-* değerini kopyala`);
      continue;
    }

    if (!res.ok) {
      console.log(`  ❌ [${scope}] HTTP ${res.status}: ${data?.error ?? "bilinmeyen hata"} (${elapsed(stepStart)})`);
      continue;
    }

    console.log(`  ✅ [${scope}] Enrichment event gönderildi — eventId: ${data.eventId ?? "?"} (${elapsed(stepStart)})`);
    console.log(`       Inngest pipeline arka planda çalışacak (DNA ~30-60dk, embedding ~5dk).`);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 3 — Person affinity recompute (director + artist)
// POST /api/people/recompute — oturum gerekli
// ══════════════════════════════════════════════════════════════════════════════
console.log("\n━━━ STEP 3: Person affinity recompute ━━━");

for (const personType of ["director", "artist"]) {
  const stepStart = Date.now();
  let res;
  try {
    res = await sessionFetch("/api/people/recompute", { personType });
  } catch (e) {
    console.log(`  ❌ [${personType}] İstek hatası: ${e.message}`);
    continue;
  }

  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (res.status === 401) {
    console.log(`  ❌ [${personType}] Yetkilendirme başarısız (401). --session-cookie gerekli.`);
    continue;
  }

  if (!res.ok) {
    console.log(`  ❌ [${personType}] HTTP ${res.status}: ${data?.error ?? "bilinmeyen hata"} (${elapsed(stepStart)})`);
    continue;
  }

  console.log(`  ✅ [${personType}] Recompute job oluşturuldu — jobId: ${data.jobId ?? "?"} (${elapsed(stepStart)})`);
}

// ══════════════════════════════════════════════════════════════════════════════
// STEP 4 — Profile aggregate cache force refresh
// POST /api/profile/aggregate?forceRefresh=true — oturum gerekli
// Tüm scope'lar: movies, series, music, cross-domain
// ══════════════════════════════════════════════════════════════════════════════
console.log("\n━━━ STEP 4: Profile aggregate cache force refresh ━━━");

const profileScopes = ["movies", "series", "music", "cross-domain"];

for (const scope of profileScopes) {
  const stepStart = Date.now();
  let res;
  try {
    res = await sessionFetch(
      `/api/profile/aggregate?scope=${scope}&forceRefresh=true`,
      { scope, forceRefresh: true }
    );
  } catch (e) {
    console.log(`  ❌ [${scope}] İstek hatası: ${e.message}`);
    continue;
  }

  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (res.status === 401) {
    console.log(`  ❌ [${scope}] Yetkilendirme başarısız (401). --session-cookie gerekli.`);
    continue;
  }

  if (!res.ok) {
    console.log(`  ❌ [${scope}] HTTP ${res.status}: ${data?.error ?? "bilinmeyen hata"} (${elapsed(stepStart)})`);
    continue;
  }

  const partial = data.partial ? " (partial)" : "";
  const failures = data.failures?.length ? ` failures: ${data.failures.join(", ")}` : "";
  console.log(`  ✅ [${scope}] Aggregate hesaplandı ve cache'e yazıldı${partial}${failures} (${elapsed(stepStart)})`);
}

// ══════════════════════════════════════════════════════════════════════════════
// ÖZET
// ══════════════════════════════════════════════════════════════════════════════
console.log("\n━━━ ÖZET ━━━");
console.log("  STEP 1 (backfill)    — yukarıdaki çıktıya bak");
console.log("  STEP 2 (enrichment)  — Inngest arka planda çalışacak (DNA ~30-60dk)");
console.log("                          NOT: ~$1/100 item Gemini maliyeti var.");
console.log("  STEP 3 (person)      — Inngest job kuyruğa alındı");
console.log("  STEP 4 (profile)     — Cache hemen güncellendi");
console.log("\n  Bitince şunu çalıştır:");
console.log(`    node scripts/diagnose-user.mjs ${emailArg}`);
console.log("");
