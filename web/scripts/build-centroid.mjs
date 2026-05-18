#!/usr/bin/env node
// user_centroids tablosunu doldur — embedding sinyali için zorunlu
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

const arg = process.argv[2];
if (!arg) { console.error("Kullanım: node scripts/build-centroid.mjs <email>"); process.exit(1); }

const { data: users } = await sb.auth.admin.listUsers();
const user = users.users.find(u => u.email === arg);
if (!user) { console.error("Kullanıcı bulunamadı:", arg); process.exit(1); }
const USER_ID = user.id;
console.log(`✓ User: ${arg} → ${USER_ID}`);

async function buildCentroidForScope(scope) {
  // 1. User'ın rating >= 6 ve DNA'lı movie'lerinin tmdb_id'lerini al (centroid için yeterli sinyal)
  const table = scope === "movie" ? "movies" : "series";
  const { data: items } = await sb
    .from(table)
    .select("tmdb_id, rating")
    .eq("user_id", USER_ID)
    .gte("rating", 6)
    .not("dna", "is", null)
    .limit(1000);

  if (!items || items.length === 0) {
    console.log(`  [${scope}] Yeterli rating'li/DNA'lı item yok`);
    return;
  }

  const tmdbIds = items.map(r => String(r.tmdb_id));
  console.log(`  [${scope}] Kandidat ${items.length} item`);

  // 2. Bu item'lerin embedding'lerini çek
  const { data: embs } = await sb
    .from("embeddings")
    .select("ext_id, embedding")
    .eq("scope", scope)
    .in("ext_id", tmdbIds);

  if (!embs || embs.length === 0) {
    console.log(`  [${scope}] Hiç embedding bulunamadı`);
    return;
  }
  console.log(`  [${scope}] Embedding bulundu: ${embs.length}/${tmdbIds.length}`);

  // 3. Vektörleri parse et + rating ile ağırlıklı topla
  const ratingMap = new Map(items.map(r => [String(r.tmdb_id), Number(r.rating ?? 7)]));
  const vectors = [];
  for (const e of embs) {
    let vec;
    if (Array.isArray(e.embedding)) vec = e.embedding;
    else if (typeof e.embedding === "string") {
      try { vec = JSON.parse(e.embedding); } catch { continue; }
    } else continue;
    if (!Array.isArray(vec) || vec.length === 0) continue;
    const weight = ratingMap.get(e.ext_id) ?? 7; // rating ağırlığı 6-10
    vectors.push({ vec, weight });
  }

  if (vectors.length === 0) {
    console.log(`  [${scope}] Parse edilebilir embedding 0`);
    return;
  }

  // 4. Ağırlıklı ortalama
  const dim = vectors[0].vec.length;
  const centroid = new Array(dim).fill(0);
  let totalWeight = 0;
  for (const { vec, weight } of vectors) {
    for (let i = 0; i < dim; i++) centroid[i] += vec[i] * weight;
    totalWeight += weight;
  }
  for (let i = 0; i < dim; i++) centroid[i] /= totalWeight;

  // 5. L2-normalize (cosine similarity için tercih edilen)
  const norm = Math.sqrt(centroid.reduce((s, x) => s + x * x, 0));
  if (norm > 0) for (let i = 0; i < dim; i++) centroid[i] /= norm;

  // 6. UPSERT user_centroids (pgvector format: "[v1,v2,...]")
  const { error } = await sb.from("user_centroids").upsert({
    user_id: USER_ID,
    scope,
    embedding: "[" + centroid.join(",") + "]",
    source_count: vectors.length,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    console.log(`  [${scope}] ❌ UPSERT hata: ${error.message}`);
  } else {
    console.log(`  [${scope}] ✅ Centroid yazıldı (dim=${dim}, source=${vectors.length})`);
  }
}

console.log("");
console.log("━━━ Building user_centroids ━━━");
for (const scope of ["movie", "series"]) {
  await buildCentroidForScope(scope);
}

console.log("");
console.log("Bitti. Discover'da embedding sinyali artık > 0 olmalı.");
