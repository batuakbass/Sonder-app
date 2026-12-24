#!/usr/bin/env node
// Scoring helper'larının gerçekten ne döndüğünü kontrol et — bug hangi step'te?
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(resolve(__dirname, "..", ".env.local"), "utf8");
for (const line of env.split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const sb = createClient(
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const USER_ID = process.argv[2];
if (!USER_ID) {
  console.error("Kullanım: node scripts/test-scoring.mjs <user-id>");
  process.exit(1);
}

// Ekrandan örnek candidate'lar (Drama+IMDb result)
const CANDIDATES = [
  "27205",   // Inception
  "238",     // Godfather
  "37899",   // Başkalarının Hayatı
  "489",     // Good Will Hunting
  "10681",   // WALL-E
];

console.log("=".repeat(60));
console.log("SCORING HELPER TEST");
console.log("=".repeat(60));
console.log(`User: ${USER_ID}`);
console.log(`Test candidates: ${CANDIDATES.join(", ")}`);
console.log("");

// ─── TEST 1: getEmbeddingsBatch eşdeğeri ───
console.log("━━━ TEST 1: embeddings tablosu (movie scope) ━━━");
const { data: embs, error: embErr } = await sb
  .from("embeddings")
  .select("scope, ext_id, model_version")
  .eq("scope", "movie")
  .in("ext_id", CANDIDATES);

if (embErr) console.log("❌ ERROR:", embErr.message);
console.log(`Bulunan: ${embs?.length ?? 0} / ${CANDIDATES.length}`);
for (const e of embs ?? []) console.log(`  ✓ ${e.ext_id} (${e.model_version})`);

console.log("");

// User'ın kendi DNA'sı olan ilk 5 filmin embedding'i var mı (centroid için)?
console.log("━━━ TEST 1b: USER'IN movies için embedding sample ━━━");
const { data: userMovies } = await sb
  .from("movies")
  .select("tmdb_id")
  .eq("user_id", USER_ID)
  .not("dna", "is", null)
  .limit(5);
const userTmdbs = (userMovies ?? []).map(r => String(r.tmdb_id));
const { data: userEmbs } = await sb
  .from("embeddings")
  .select("ext_id")
  .eq("scope", "movie")
  .in("ext_id", userTmdbs);
console.log(`User'ın 5 DNA'lı movie'si: ${userTmdbs.join(", ")}`);
console.log(`Bunlar için embedding: ${userEmbs?.length ?? 0} / 5`);

console.log("");

// ─── TEST 2: user_person_affinity ───
console.log("━━━ TEST 2: user_person_affinity (director) ━━━");
const { data: persons, error: personErr } = await sb
  .from("user_person_affinity")
  .select("ext_id, affinity_score, interaction_count, person_type")
  .eq("user_id", USER_ID)
  .eq("person_type", "director")
  .order("affinity_score", { ascending: false })
  .limit(10);

if (personErr) console.log("❌ ERROR:", personErr.message);
console.log(`Top director count: ${persons?.length ?? 0}`);
for (const p of (persons ?? []).slice(0, 5)) {
  console.log(`  ${p.ext_id}  score=${p.affinity_score}  count=${p.interaction_count}`);
}

console.log("");

// ─── TEST 3: user_profile_cache ───
console.log("━━━ TEST 3: user_profile_cache (scope='movies' vs 'movie') ━━━");
const { data: caches } = await sb
  .from("user_profile_cache")
  .select("scope, computed_at, letterboxd_stats")
  .eq("user_id", USER_ID);

for (const c of caches ?? []) {
  const dist = c.letterboxd_stats?.decadeDistribution;
  console.log(`  scope='${c.scope}' decadeDist=${dist ? Object.keys(dist).length + " dekat" : "BOŞ"}`);
}
console.log(`⚠️ discoverPipeline 'scope === series ? series : movies' ile sorgu yapıyor`);
console.log(`   movies scope için route 'movie' geçiyor → cache lookup 'movies' arıyor`);

console.log("");

// ─── TEST 4: movies tablosunda candidates için director field var mı? ───
console.log("━━━ TEST 4: movies tablosu — candidate directors ━━━");
const { data: candMovies } = await sb
  .from("movies")
  .select("tmdb_id, title, director, directors")
  .in("tmdb_id", CANDIDATES.map(Number))
  .limit(20);

console.log(`Bulunan candidate movie row: ${candMovies?.length ?? 0}`);
for (const m of candMovies ?? []) {
  console.log(`  ${m.tmdb_id}  ${m.title}  director="${m.director ?? "?"}" directors=${JSON.stringify(m.directors)}`);
}

console.log("");

// ─── TEST 5: ANY user'a ait candidate movie var mı, varsa director? ───
console.log("━━━ TEST 5: candidates global database'de director'lı mı? ━━━");
const { data: anyMovies } = await sb
  .from("movies")
  .select("tmdb_id, title, director, user_id")
  .in("tmdb_id", CANDIDATES.map(Number))
  .limit(20);
console.log(`Toplam row (cross-user): ${anyMovies?.length ?? 0}`);
const uniqTmdb = new Set((anyMovies ?? []).map(r => r.tmdb_id));
console.log(`Benzersiz tmdb_id: ${uniqTmdb.size} / ${CANDIDATES.length}`);
for (const tmdb of CANDIDATES) {
  const rows = (anyMovies ?? []).filter(r => String(r.tmdb_id) === tmdb);
  const dir = rows.find(r => r.director)?.director;
  console.log(`  ${tmdb}: ${rows.length} row, herhangi birinde director: ${dir ?? "YOK"}`);
}

console.log("");

// ─── TEST 6: Schema check — embeddings PK + columns ───
console.log("━━━ TEST 6: Şema sample — embeddings ilk row ━━━");
const { data: anyEmb } = await sb.from("embeddings").select("*").limit(1).maybeSingle();
if (anyEmb) {
  console.log("Kolonlar:", Object.keys(anyEmb).join(", "));
  console.log("Embedding dim:", Array.isArray(anyEmb.embedding) ? anyEmb.embedding.length : "string/JSON");
}

console.log("");
console.log("=".repeat(60));
console.log("ÖZET — Hangi sinyal neden 0?");
console.log("=".repeat(60));
