import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(resolve(__dirname, "..", ".env.local"), "utf8");
for (const line of env.split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

// Import findSimilarItems (Next.js aliases might not resolve automatically in standard Node,
// so we can resolve them via relative paths, or use register)
import { findSimilarItems } from "../src/lib/recommender/similarItems.js";

async function run() {
  console.log("Starting test for similar items for TMDB ID 7345...");
  const start = Date.now();
  try {
    const items = await findSimilarItems({
      scope: "movie",
      tmdbIds: [7345],
      limit: 12
    });
    console.log(`Successfully completed in ${Date.now() - start}ms`);
    console.log(`Found ${items.length} similar items.`);
    console.log(JSON.stringify(items, null, 2));
  } catch (error) {
    console.error("Error running findSimilarItems:", error);
  }
}

run();
