import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load env
function loadEnv() {
  const envPath = path.resolve(__dirname, "../.env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    process.env[key] = value;
  }
}
loadEnv();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tmdbKey = process.env.NEXT_PUBLIC_TMDB_API_KEY;
const supabase = createClient(url, serviceKey);

async function fetchItemTags(scope, extIds) {
  const start = Date.now();
  const map = new Map();
  if (extIds.length === 0) return map;
  const { data, error } = await supabase
    .from("item_themes")
    .select("ext_id, canonical_tag")
    .eq("scope", scope)
    .in("ext_id", extIds.map(String));
  console.log(`[Timer] fetchItemTags took ${Date.now() - start}ms (fetched ${data?.length || 0} rows)`);
  return map;
}

async function getEmbedding(scope, extId) {
  const start = Date.now();
  const { data, error } = await supabase
    .from("embeddings")
    .select("embedding")
    .eq("scope", scope)
    .eq("ext_id", extId)
    .single();
  console.log(`[Timer] getEmbedding took ${Date.now() - start}ms`);
  if (error || !data) return null;
  const raw = data.embedding;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return JSON.parse(raw);
  return null;
}

async function findSimilar(scope, queryEmbedding) {
  const start = Date.now();
  const { data, error } = await supabase.rpc("search_similar_embeddings", {
    query_embedding: "[" + queryEmbedding.join(",") + "]",
    search_scope: scope,
    match_limit: 80,
    exclude_ext_ids: ["7345"],
    max_distance: 2.0,
  });
  console.log(`[Timer] findSimilar (pgvector kNN RPC) took ${Date.now() - start}ms (returned ${data?.length || 0} items)`);
  return data || [];
}

async function getEmbeddingsBatch(scope, extIds) {
  const start = Date.now();
  const { data, error } = await supabase
    .from("embeddings")
    .select("ext_id, embedding")
    .eq("scope", scope)
    .in("ext_id", extIds);
  console.log(`[Timer] getEmbeddingsBatch took ${Date.now() - start}ms (fetched ${data?.length || 0} items)`);
}

async function supabaseGet(source, key) {
  const { data } = await supabase
    .from("external_cache")
    .select("payload, expires_at")
    .eq("source", source)
    .eq("cache_key", key)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data?.payload ?? null;
}

async function supabaseSet(source, key, payload) {
  if (payload === null || payload === undefined) return;
  await supabase.from("external_cache").upsert({
    source,
    cache_key: key,
    payload,
    expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  });
}

async function testAll() {
  const scope = "movie";
  const tmdbId = 7345;

  console.log("--- START SIMULATED similarity pipeline ---");

  // Step 1: Input item data
  const emb = await getEmbedding(scope, String(tmdbId));
  await fetchItemTags(scope, [tmdbId]);

  // Step 2: Candidates
  let candidates = [];
  if (emb) {
    const knn = await findSimilar(scope, emb);
    candidates = knn.map(k => Number(k.ext_id));
  }

  // Fetch candidate tags & batch embeddings
  await fetchItemTags(scope, candidates);
  await getEmbeddingsBatch(scope, candidates.map(String));

  // Step 3: Enriching 24 candidates (Simulating the parallel fetchCredits + fetchTmdbDetail)
  const top24 = candidates.slice(0, 24);
  console.log(`Enriching top ${top24.length} candidates...`);

  const startEnrich = Date.now();
  const enrichmentResults = await Promise.allSettled(
    top24.map(async (id) => {
      // 1. fetchCredits (calls cacheOrFetch => supabaseGet, then if miss, tmdb fetch + supabaseSet)
      const cacheKey = `movie-credits:${id}`;
      let credits = await supabaseGet("tmdb", cacheKey);
      if (!credits) {
        // mock TMDB fetch
        const res = await fetch(`https://api.themoviedb.org/3/movie/${id}/credits?api_key=${tmdbKey}`);
        if (res.ok) {
          credits = await res.json();
          await supabaseSet("tmdb", cacheKey, { mock: "credits_data" });
        }
      }

      // 2. fetchTmdbDetail (calls TMDB direct fetch)
      const resDetail = await fetch(`https://api.themoviedb.org/3/movie/${id}?api_key=${tmdbKey}&language=tr-TR`);
      if (resDetail.ok) {
        await resDetail.json();
      }
    })
  );

  console.log(`[Timer] Total enrichment of 24 items took ${Date.now() - startEnrich}ms`);
}

testAll();
