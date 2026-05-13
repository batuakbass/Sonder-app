/**
 * Universal series import parser
 * Supports:
 *  - Sondera CSV template (title, year, rating, status)
 *  - Trakt CSV export
 *  - JSON array format
 *
 * All ratings are converted to 1-10 scale.
 */

// ── Types ────────────────────────────────────────────────────────────────────

export interface SeriesImportEntry {
  name: string;
  year: string;
  rating?: number;      // 1-10 scale
  status: "completed" | "in_progress" | "backlog";
}

export interface SeriesImportResult {
  watched: SeriesImportEntry[];   // completed + in_progress
  watchlist: SeriesImportEntry[]; // backlog
  stats: {
    totalWatched: number;
    totalWatchlist: number;
    withRatings: number;
  };
}

// ── CSV Parser ───────────────────────────────────────────────────────────────

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]).map((h) => h.trim().toLowerCase());

  return lines.slice(1).map((line) => {
    const values = parseCSVLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      row[header] = (values[i] || "").trim();
    });
    return row;
  });
}

// ── Status Normalizer ────────────────────────────────────────────────────────

function normalizeStatus(raw: string): SeriesImportEntry["status"] {
  const lower = raw.toLowerCase().trim();
  if (["completed", "watched", "finished", "izlendi", "tamamlandı", "done"].includes(lower)) {
    return "completed";
  }
  if (["in_progress", "watching", "izleniyor", "devam", "current"].includes(lower)) {
    return "in_progress";
  }
  return "backlog";
}

// ── Rating Normalizer ────────────────────────────────────────────────────────

function normalizeRating(raw: string): number | undefined {
  const num = parseFloat(raw);
  if (isNaN(num) || num <= 0) return undefined;

  // If it looks like a 5-point scale (common in Trakt), convert to 10
  if (num <= 5 && num % 0.5 === 0) {
    return Math.round(num * 2);
  }
  // If already on 10 scale
  if (num <= 10) {
    return Math.round(num);
  }
  // If on 100 scale (Trakt sometimes uses this)
  if (num <= 100) {
    return Math.round(num / 10);
  }
  return undefined;
}

// ── Format Detectors ─────────────────────────────────────────────────────────

function isTraktCSV(headers: string[]): boolean {
  // Trakt exports typically have these columns
  return headers.some((h) => ["trakt id", "tmdb id", "imdb id"].includes(h));
}

// ── Parsers ──────────────────────────────────────────────────────────────────

function parseSonderaCSV(text: string): SeriesImportEntry[] {
  const rows = parseCSV(text);
  return rows
    .filter((row) => row["title"] || row["name"] || row["dizi"])
    .map((row) => ({
      name: row["title"] || row["name"] || row["dizi"] || "",
      year: row["year"] || row["yıl"] || row["yil"] || "",
      rating: normalizeRating(row["rating"] || row["puan"] || ""),
      status: normalizeStatus(row["status"] || row["durum"] || "completed"),
    }));
}

function parseTraktCSV(text: string): SeriesImportEntry[] {
  const rows = parseCSV(text);
  return rows
    .filter((row) => row["title"] || row["name"])
    .map((row) => ({
      name: row["title"] || row["name"] || "",
      year: row["year"] || "",
      rating: normalizeRating(row["my rating"] || row["rating"] || ""),
      status: normalizeStatus(row["status"] || row["type"] || "completed"),
    }));
}

function parseJSON(text: string): SeriesImportEntry[] {
  try {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : data.items || data.series || data.shows || [];
    return arr
      .filter((item: Record<string, unknown>) => item.title || item.name)
      .map((item: Record<string, unknown>) => ({
        name: (item.title || item.name || "") as string,
        year: String(item.year || ""),
        rating: normalizeRating(String(item.rating || item.score || "")),
        status: normalizeStatus(String(item.status || "completed")),
      }));
  } catch {
    return [];
  }
}

// ── Main Parser ──────────────────────────────────────────────────────────────

export function parseSeriesImport(text: string, format?: "csv" | "json"): SeriesImportResult {
  let entries: SeriesImportEntry[] = [];

  // Auto-detect format
  const trimmed = text.trim();
  const isJSON = format === "json" || trimmed.startsWith("[") || trimmed.startsWith("{");

  if (isJSON) {
    entries = parseJSON(trimmed);
  } else {
    // Check if it's Trakt or Sondera format
    const firstLine = trimmed.split("\n")[0].toLowerCase();
    const headers = firstLine.split(",").map((h) => h.trim());

    if (isTraktCSV(headers)) {
      entries = parseTraktCSV(trimmed);
    } else {
      entries = parseSonderaCSV(trimmed);
    }
  }

  // Deduplicate by name+year (keep highest rating)
  const deduped = new Map<string, SeriesImportEntry>();
  for (const entry of entries) {
    const key = `${entry.name.toLowerCase()}__${entry.year}`;
    const existing = deduped.get(key);
    if (!existing || (entry.rating || 0) > (existing.rating || 0)) {
      deduped.set(key, entry);
    }
  }

  const all = Array.from(deduped.values());
  const watched = all.filter((e) => e.status !== "backlog")
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const watchlist = all.filter((e) => e.status === "backlog");

  return {
    watched,
    watchlist,
    stats: {
      totalWatched: watched.length,
      totalWatchlist: watchlist.length,
      withRatings: all.filter((e) => e.rating && e.rating > 0).length,
    },
  };
}

// ── Template Generator ───────────────────────────────────────────────────────

export function generateCSVTemplate(): string {
  return `title,year,rating,status
Breaking Bad,2008,10,completed
Succession,2018,9,completed
The Bear,2022,8,in_progress
Severance,2022,,backlog
`;
}

export function downloadCSVTemplate(): void {
  const csv = generateCSVTemplate();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "sondera_series_template.csv";
  link.click();
  URL.revokeObjectURL(url);
}
