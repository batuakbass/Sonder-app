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
const sb = createClient(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const USER_ID = process.argv[2];
if (!USER_ID) {
  console.error("Kullanım: node scripts/diag-anti-rep.mjs <user-id>");
  process.exit(1);
}

console.log("=== ANTI-REP DİAGNOSE ===\n");

// Son 7 gün gösterilenler
const since = new Date(Date.now() - 7 * 86400000).toISOString();
const { data: shown, count } = await sb
  .from("shown_recommendations")
  .select("ext_id, scope, source, shown_at", { count: "exact" })
  .eq("user_id", USER_ID)
  .gte("shown_at", since)
  .order("shown_at", { ascending: false })
  .limit(100);

console.log(`Son 7 gün gösterilen: ${count} kayıt`);
if (shown && shown.length > 0) {
  console.log("\nİlk 20:");
  for (const s of shown.slice(0, 20)) console.log(`  ${s.shown_at} | scope=${s.scope} | ext=${s.ext_id} | src=${s.source}`);
} else {
  console.log("❌ Hiç kayıt YOK — anti-rep yazımı çalışmıyor!");
}

// En sık önerilenler (tekrar sorununu görelim)
const { data: dupes } = await sb
  .from("shown_recommendations")
  .select("ext_id, scope")
  .eq("user_id", USER_ID)
  .gte("shown_at", since);

if (dupes) {
  const freqMap = new Map();
  for (const d of dupes) {
    const key = `${d.scope}:${d.ext_id}`;
    freqMap.set(key, (freqMap.get(key) ?? 0) + 1);
  }
  const dupCount = [...freqMap.values()].filter(c => c > 1).length;
  console.log(`\n${dupCount} item birden çok kez gösterilmiş (anti-rep çalışıyorsa 0 olmalı).`);
  const topDupes = [...freqMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  console.log("En çok tekrar edenler:");
  for (const [k, c] of topDupes) console.log(`  ${k}: ${c}x`);
}

// User movies için DNA + embedding coverage
console.log("\n=== ŞU AN DB DURUMU ===");
const { count: dnaCount } = await sb.from("movies").select("*", { count: "exact", head: true }).eq("user_id", USER_ID).not("dna", "is", null);
const { count: embCount } = await sb.from("embeddings").select("*", { count: "exact", head: true }).eq("scope", "movie");
const { data: cent } = await sb.from("user_centroids").select("source_count, updated_at").eq("user_id", USER_ID).eq("scope", "movie").maybeSingle();
const { count: persCount } = await sb.from("user_person_affinity").select("*", { count: "exact", head: true }).eq("user_id", USER_ID);
const { data: cache } = await sb.from("user_profile_cache").select("scope, top_directors, computed_at").eq("user_id", USER_ID);

console.log(`movies with DNA: ${dnaCount}`);
console.log(`embeddings (movie scope total): ${embCount}`);
console.log(`user_centroid: source_count=${cent?.source_count} updated=${cent?.updated_at}`);
console.log(`user_person_affinity rows: ${persCount}`);
console.log(`profile cache rows: ${cache?.length}`);
for (const c of cache ?? []) {
  const dirs = c.top_directors;
  const dirNames = Array.isArray(dirs) ? dirs.slice(0, 3).map(d => d.name).join(", ") : "?";
  console.log(`  [${c.scope}] top: ${dirNames} (computed ${c.computed_at})`);
}
