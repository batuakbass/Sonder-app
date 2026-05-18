#!/usr/bin/env node
// User health diagnose — Supabase service role ile direkt sorgu.
// Çalıştırma:
//   cd web
//   node scripts/diagnose-user.mjs batuhanakbas33@gmail.com
//
// Çıktı: kullanıcının discover sinyallerini neyin tıkadığını gösteren tablo.

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, "..", ".env.local");

// .env.local yükle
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
} catch (e) {
  console.error("⚠️  .env.local bulunamadı:", envPath);
  process.exit(1);
}

const URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!URL || !KEY) {
  console.error("⚠️  SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik");
  process.exit(1);
}

const sb = createClient(URL, KEY, { auth: { persistSession: false } });

const arg = process.argv[2];
if (!arg) {
  console.error("Kullanım: node scripts/diagnose-user.mjs <email-veya-uuid>");
  process.exit(1);
}

// Email mi UUID mi?
let userId = arg;
if (arg.includes("@")) {
  const { data, error } = await sb.auth.admin.listUsers();
  if (error) { console.error(error); process.exit(1); }
  const u = data.users.find(x => x.email === arg);
  if (!u) { console.error(`Kullanıcı bulunamadı: ${arg}`); process.exit(1); }
  userId = u.id;
  console.log(`✓ User resolved: ${arg} → ${userId}\n`);
}

const fmt = (label, n, target) => {
  const okMark = target == null ? "  " : (n >= target ? "✅" : "❌");
  const targetStr = target != null ? `  (hedef ≥ ${target})` : "";
  return `${okMark} ${label.padEnd(42)} ${String(n).padStart(8)}${targetStr}`;
};

const section = (title) => console.log(`\n━━━ ${title} ━━━`);

async function count(table, filterFn) {
  const q = sb.from(table).select("*", { count: "exact", head: true });
  const built = filterFn ? filterFn(q) : q;
  const { count, error } = await built;
  if (error) return { error: error.message, count: 0 };
  return { count: count ?? 0 };
}

// ============ KÜTÜPHANE ============
section("KÜTÜPHANE (movies + series)");

const totalMovies = await count("movies", q => q.eq("user_id", userId));
const moviesRated = await count("movies", q => q.eq("user_id", userId).not("rating", "is", null));
const moviesHigh = await count("movies", q => q.eq("user_id", userId).gte("rating", 8));
const moviesVeryHigh = await count("movies", q => q.eq("user_id", userId).gte("rating", 7));

console.log(fmt("Toplam film", totalMovies.count));
console.log(fmt("Puanlı film", moviesRated.count));
console.log(fmt("Favori adayı (rating ≥ 8)", moviesHigh.count, 5));
console.log(fmt("Keyword adayı (rating ≥ 7)", moviesVeryHigh.count, 10));

const totalSeries = await count("series", q => q.eq("user_id", userId));
const seriesHigh = await count("series", q => q.eq("user_id", userId).gte("rating", 8));
console.log(fmt("Toplam dizi", totalSeries.count));
console.log(fmt("Favori dizi (rating ≥ 8)", seriesHigh.count));

// ============ DNA COVERAGE ============
section("DNA COVERAGE (embedding sinyali ön koşulu)");

const moviesWithDna = await count("movies", q => q.eq("user_id", userId).not("dna", "is", null));
const moviesNoDna = totalMovies.count - moviesWithDna.count;
const dnaPct = totalMovies.count ? Math.round(moviesWithDna.count / totalMovies.count * 100) : 0;

console.log(fmt("DNA'lı film", moviesWithDna.count));
console.log(fmt("DNA'sız film (eksik)", moviesNoDna, 0));
console.log(`   DNA coverage: ${dnaPct}%  ${dnaPct >= 80 ? "✅" : "❌ → analiz tetikle"}`);

const seriesWithDna = await count("series", q => q.eq("user_id", userId).not("dna", "is", null));
console.log(fmt("DNA'lı dizi", seriesWithDna.count));

// ============ EMBEDDINGS ============
section("EMBEDDINGS (embedding sinyali doğrudan kaynağı)");

const { data: movieIds } = await sb.from("movies").select("tmdb_id").eq("user_id", userId).not("dna", "is", null).limit(1000);
const tmdbIds = (movieIds ?? []).map(r => String(r.tmdb_id));

let embCount = 0;
if (tmdbIds.length > 0) {
  // Schema (migration 0007): ext_id (not external_id), PK (scope, ext_id)
  const { data: embs } = await sb.from("embeddings").select("ext_id").in("ext_id", tmdbIds).eq("scope", "movie");
  embCount = embs?.length ?? 0;
}
console.log(fmt("Movies için embedding sayısı", embCount, tmdbIds.length));
console.log(`   Embedding coverage: ${tmdbIds.length ? Math.round(embCount / tmdbIds.length * 100) : 0}% of DNA'lı movies`);
if (embCount < tmdbIds.length) {
  console.log(`   ❌ → /api/library/trigger-enrichment ile generateEmbeddingsForUser tetikle`);
}

// ============ EXTERNAL METADATA (imdb_rating, metascore, genres) ============
section("EXTERNAL METADATA (external + qualityMultiplier + decadeMatch için)");

const moviesWithImdb = await count("movies", q => q.eq("user_id", userId).not("imdb_rating", "is", null));
const moviesWithGenres = await count("movies", q => q.eq("user_id", userId).not("genres", "is", null));
const moviesWithVoteAvg = await count("movies", q => q.eq("user_id", userId).not("tmdb_vote_average", "is", null));

console.log(fmt("imdb_rating dolu", moviesWithImdb.count, Math.floor(totalMovies.count * 0.7)));
console.log(fmt("genres dolu", moviesWithGenres.count, Math.floor(totalMovies.count * 0.9)));
console.log(fmt("tmdb_vote_average dolu", moviesWithVoteAvg.count, Math.floor(totalMovies.count * 0.9)));
if (moviesWithImdb.count < totalMovies.count * 0.5) {
  console.log(`   ❌ → POST /api/admin/backfill-external-ratings { scope: "movies" }`);
}

// ============ PERSON AFFINITY ============
section("PERSON AFFINITY (person sinyali kaynağı)");

const personDir = await count("user_person_affinity", q => q.eq("user_id", userId).eq("person_type", "director"));
const personAct = await count("user_person_affinity", q => q.eq("user_id", userId).eq("person_type", "actor"));
console.log(fmt("director affinity satırı", personDir.count, 5));
console.log(fmt("actor affinity satırı", personAct.count, 10));
if (personDir.count < 3 || personAct.count < 5) {
  console.log(`   ❌ → POST /api/people/recompute { personType: "director" } + actor`);
}

// ============ PROFILE CACHE (decadeMatch için) ============
section("PROFILE CACHE (decadeMatch + streamingMatch için)");

const { data: cacheRows } = await sb.from("user_profile_cache").select("*").eq("user_id", userId);
console.log(fmt("user_profile_cache satırı", cacheRows?.length ?? 0, 1));
if (cacheRows && cacheRows.length > 0) {
  for (const row of cacheRows) {
    const dist = row.letterboxd_stats?.decadeDistribution;
    const distOk = dist && Object.keys(dist).length > 0;
    console.log(`     [${row.scope}] decadeDistribution: ${distOk ? "✅ " + Object.keys(dist).join(",") : "❌ boş"}`);
    console.log(`     [${row.scope}] computed_at: ${row.computed_at}`);
  }
} else {
  console.log(`   ❌ → GET /api/profile/aggregate?force_refresh=true tetikle`);
}

const { data: prefRow } = await sb.from("user_preferences").select("streaming_providers, region").eq("user_id", userId).maybeSingle();
console.log(fmt("user_preferences (streaming)", prefRow?.streaming_providers?.length ?? 0, 1));
if (!prefRow?.streaming_providers?.length) {
  console.log(`   ⚠️  → Profile sayfasında StreamingPreferencesCard'tan platform seç`);
}

// ============ CF / ITEM NEIGHBORS ============
section("CF / item_neighbors (cf sinyali kaynağı, MovieLens ETL)");

const inTotal = await count("item_neighbors", q => q.eq("scope", "movie"));
console.log(fmt("item_neighbors movies satırı", inTotal.count, 10000));
if (inTotal.count < 5000) {
  console.log(`   ❌ → ETL çalıştır: cd etl && .\\run.ps1 neighbors --reset`);
}

// ============ ANTI-REP / SHOWN ============
section("SHOWN RECOMMENDATIONS (anti-rep)");

const shownRecent = await count("shown_recommendations", q => q.eq("user_id", userId).eq("scope", "movies").gte("shown_at", new Date(Date.now() - 7*86400000).toISOString()));
console.log(fmt("Son 7 günde gösterilen movie", shownRecent.count));
console.log(`   (anti-rep çalışıyorsa burada > 0 olur — discover çağrıldığında yazılır)`);

// ============ BACKGROUND JOBS ============
section("BACKGROUND JOBS");

const { data: jobs } = await sb.from("background_jobs").select("kind, status, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(10);
if (jobs && jobs.length > 0) {
  for (const j of jobs) {
    console.log(`   ${j.status.padEnd(10)} ${j.kind.padEnd(28)} ${j.created_at}`);
  }
} else {
  console.log(`   ⚠️  Hiç job kaydı yok — Inngest tetiklenmemiş olabilir`);
}

// ============ ÖZET + DÜZELTME PLANI ============
section("ÖZET — ÖNCE BUNLAR");

const fixes = [];
if (moviesNoDna > 50) fixes.push(`1. ${moviesNoDna} filmin DNA'sı yok → DNA batch analiz`);
if (embCount < tmdbIds.length * 0.8) fixes.push(`2. Embedding eksik (${embCount}/${tmdbIds.length}) → enrichment tetikle`);
if (moviesWithImdb.count < totalMovies.count * 0.5) fixes.push(`3. External metadata yok → /api/admin/backfill-external-ratings`);
if (personDir.count < 3) fixes.push(`4. Person affinity boş → /api/people/recompute`);
if (!cacheRows?.length) fixes.push(`5. Profile cache yok → /api/profile/aggregate?force_refresh=true`);
if (inTotal.count < 5000) fixes.push(`6. item_neighbors boş → ETL çalıştır`);

if (fixes.length === 0) {
  console.log("✅ Tüm sinyaller hazır — discover'da scoreBreakdown > 0 görmelisin");
} else {
  for (const f of fixes) console.log(`   ${f}`);
}

console.log("\nBitti.\n");
