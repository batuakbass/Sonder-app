import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const root = path.resolve(__dirname, "../..");

const ALLOWED_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".sql", ".json", ".md"]);

function searchDir(dir, query) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (file === "node_modules" || file === ".next" || file === ".git" || file === "public") continue;
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      searchDir(fullPath, query);
    } else {
      const ext = path.extname(file);
      if (!ALLOWED_EXTS.has(ext)) continue;
      if (stat.size > 1024 * 1024) continue; // skip files > 1MB
      
      const content = fs.readFileSync(fullPath, "utf-8");
      if (content.includes(query)) {
        console.log(`Found "${query}" in: ${fullPath}`);
      }
    }
  }
}

searchDir(root, "external_cache");
