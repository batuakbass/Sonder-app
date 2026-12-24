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
  console.error("Kullanım: node scripts/test-centroid-fetch.mjs <user-id>");
  process.exit(1);
}

console.log("=== TEST: user_centroids row VAR mı? ===");
const { data: allCentroids } = await sb.from("user_centroids").select("user_id, scope, source_count, updated_at");
for (const c of allCentroids ?? []) console.log(`  ${c.user_id} | ${c.scope} | count=${c.source_count} | ${c.updated_at}`);

console.log("\n=== TEST: getUserCentroid gibi sorgu (.single, scope=movie) ===");
const { data, error } = await sb
  .from("user_centroids")
  .select("embedding, source_count")
  .eq("user_id", USER_ID)
  .eq("scope", "movie")
  .single();
console.log("error:", error?.message ?? "yok");
console.log("data var mı:", !!data);
console.log("source_count:", data?.source_count);
console.log("embedding type:", typeof data?.embedding, Array.isArray(data?.embedding) ? "array" : "");
console.log("embedding sample:", typeof data?.embedding === "string" ? data.embedding.substring(0, 50) : Array.isArray(data?.embedding) ? data.embedding.slice(0, 3) : "?");

console.log("\n=== TEST: Inception (27205) embedding cosine to centroid ===");
const { data: incEmb } = await sb.from("embeddings").select("embedding").eq("scope", "movie").eq("ext_id", "27205").single();
if (incEmb && data) {
  const parse = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === "string") { try { return JSON.parse(v); } catch { return null; } }
    return null;
  };
  const a = parse(incEmb.embedding);
  const b = parse(data.embedding);
  if (a && b && a.length === b.length) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i]*b[i]; na += a[i]*a[i]; nb += b[i]*b[i]; }
    const cos = dot / (Math.sqrt(na) * Math.sqrt(nb));
    console.log(`Cosine similarity (Inception ↔ user centroid): ${cos.toFixed(4)}`);
    console.log(`Normalized (0-1): ${((cos+1)/2).toFixed(4)}`);
    console.log(`→ embedding component bekleniyor: ${(0.22 * (cos+1)/2).toFixed(4)} (weight 0.22)`);
  } else {
    console.log("Parse hatası — a:", a?.length, "b:", b?.length);
  }
} else {
  console.log("Inception embedding veya centroid yok");
}

console.log("\n=== TEST: getUserTopPersons gibi sorgu ===");
const { data: persons } = await sb
  .from("user_person_affinity")
  .select("ext_id, affinity_score, interaction_count")
  .eq("user_id", USER_ID)
  .eq("person_type", "director")
  .order("affinity_score", { ascending: false })
  .limit(5);
console.log(`Top 5 director:`);
for (const p of persons ?? []) console.log(`  ${p.ext_id} score=${p.affinity_score} count=${p.interaction_count}`);
