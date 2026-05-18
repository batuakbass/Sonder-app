#!/usr/bin/env node
// Profil sayfasındaki "5216, 3026..." → "Christopher Nolan, Steven Spielberg..."
// TMDB person API'den name + avatar çek, user_profile_cache.top_directors/top_actors yenile.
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

const TMDB_KEY = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
if (!TMDB_KEY) { console.error("TMDB_API_KEY eksik"); process.exit(1); }

const arg = process.argv[2];
if (!arg) { console.error("Kullanım: node scripts/fix-profile-names.mjs <email>"); process.exit(1); }
const { data: users } = await sb.auth.admin.listUsers();
const user = users.users.find(u => u.email === arg);
if (!user) { console.error("Kullanıcı bulunamadı"); process.exit(1); }
const USER_ID = user.id;
console.log(`✓ User: ${arg} → ${USER_ID}`);

async function fetchPersonDetails(personId) {
  try {
    const r = await fetch(`https://api.themoviedb.org/3/person/${personId}?language=en-US&api_key=${TMDB_KEY}`);
    if (!r.ok) return null;
    const j = await r.json();
    return {
      name: j.name ?? null,
      avatar: j.profile_path ? `https://image.tmdb.org/t/p/w185${j.profile_path}` : null,
      knownFor: j.known_for_department ?? null,
    };
  } catch { return null; }
}

async function buildTopList(personType, limit = 8) {
  const { data: rows } = await sb
    .from("user_person_affinity")
    .select("ext_id, affinity_score, interaction_count")
    .eq("user_id", USER_ID)
    .eq("person_type", personType)
    .order("affinity_score", { ascending: false })
    .order("interaction_count", { ascending: false })  // tie-breaker: çok izlenen önce
    .limit(limit * 3);  // 3x al, name resolve sonrası filtrele

  if (!rows || rows.length === 0) return [];

  console.log(`  [${personType}] candidate: ${rows.length}`);

  // TMDB person details — paralel batch
  const results = await Promise.allSettled(
    rows.slice(0, limit * 2).map(async (r) => {
      const details = await fetchPersonDetails(r.ext_id);
      return { row: r, details };
    })
  );

  const list = [];
  for (const res of results) {
    if (res.status !== "fulfilled") continue;
    const { row, details } = res.value;
    if (!details?.name) continue;
    list.push({
      extId: row.ext_id,
      name: details.name,
      avatar: details.avatar,
      affinityScore: row.affinity_score,
      workCount: row.interaction_count,
    });
    if (list.length >= limit) break;
  }
  console.log(`  [${personType}] name resolve OK: ${list.length}/${limit}`);
  return list;
}

console.log("\n━━━ Building top directors + actors ━━━");
const topDirectors = await buildTopList("director", 8);
const topActors = await buildTopList("actor", 8);

console.log("\nTop directors:");
for (const d of topDirectors.slice(0, 5)) console.log(`  ${d.name} (id=${d.extId}, score=${d.affinityScore}, works=${d.workCount})`);
console.log("\nTop actors:");
for (const a of topActors.slice(0, 5)) console.log(`  ${a.name} (id=${a.extId}, score=${a.affinityScore}, works=${a.workCount})`);

// UPSERT — movies + cross-domain scope için (sadece bu ikisinde top_directors var)
for (const scope of ["movies", "cross-domain"]) {
  const { data: existing } = await sb
    .from("user_profile_cache")
    .select("*")
    .eq("user_id", USER_ID)
    .eq("scope", scope)
    .maybeSingle();

  if (!existing) {
    console.log(`\n  ⚠️ [${scope}] mevcut cache yok, oluşturuluyor`);
  }

  const payload = {
    user_id: USER_ID,
    scope,
    top_directors: topDirectors,
    top_actors: topActors,
    // diğer field'ları koru
    ...(existing ? {
      aggregate_dna: existing.aggregate_dna,
      radar_axes: existing.radar_axes,
      letterboxd_stats: existing.letterboxd_stats,
      cross_domain_bridges: existing.cross_domain_bridges,
      dominant_tags: existing.dominant_tags,
      taste_statement: existing.taste_statement,
    } : {}),
    computed_at: new Date().toISOString(),
  };

  const { error } = await sb.from("user_profile_cache").upsert(payload, { onConflict: "user_id,scope" });
  if (error) console.log(`  ❌ [${scope}] ${error.message}`);
  else console.log(`  ✅ [${scope}] top_directors + top_actors yazıldı`);
}

console.log("\nBitti. Profil sayfasını yenile.");
