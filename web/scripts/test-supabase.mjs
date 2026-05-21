import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Simple manual .env.local parser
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

console.log("Supabase URL:", url);
console.log("Has Service Key:", !!serviceKey);
console.log("TMDB Key:", tmdbKey);

if (!url || !serviceKey) {
  console.error("Missing credentials");
  process.exit(1);
}

const supabase = createClient(url, serviceKey);

async function testSupabase() {
  console.log("Testing Supabase connection...");
  const start = Date.now();
  try {
    const { data, error } = await supabase
      .from("embeddings")
      .select("ext_id")
      .limit(5);

    if (error) {
      console.error("Supabase query error:", error);
    } else {
      console.log(`Supabase query successful! Took ${Date.now() - start}ms. Data size:`, data.length);
      console.log("Data sample:", data);
    }
  } catch (err) {
    console.error("Supabase connection exception:", err);
  }
}

async function testTMDB() {
  console.log("Testing TMDB fetch...");
  const start = Date.now();
  try {
    const res = await fetch(`https://api.themoviedb.org/3/movie/7345?api_key=${tmdbKey}&language=tr-TR`);
    if (!res.ok) {
      console.error("TMDB HTTP error:", res.status, res.statusText);
    } else {
      const data = await res.json();
      console.log(`TMDB fetch successful! Took ${Date.now() - start}ms. Title:`, data.title);
    }
  } catch (err) {
    console.error("TMDB exception:", err);
  }
}

async function run() {
  await testSupabase();
  await testTMDB();
  process.exit(0);
}

run();
