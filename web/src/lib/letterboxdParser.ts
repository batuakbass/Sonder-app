/**
 * Letterboxd ZIP export parser
 * Reads diary.csv, ratings.csv, watched.csv, watchlist.csv
 * and produces a unified import-ready list.
 *
 * Letterboxd uses 0.5–5 star rating → we convert to 1–10 scale.
 */

import JSZip from "jszip";

// ── Types ────────────────────────────────────────────────────────────────────

export interface LetterboxdEntry {
  name: string;
  year: string;
  rating?: number;       // 1-10 scale (converted from 0.5-5)
  originalRating?: number; // Original Letterboxd 0.5-5 scale
  date?: string;         // YYYY-MM-DD
  rewatch?: boolean;
  tags?: string[];
  review?: string;
  customLists?: string[]; // User's custom list names this movie appears in
  letterboxdUri?: string;
}

export interface LetterboxdImportResult {
  watched: LetterboxdEntry[];   // status → completed
  watchlist: LetterboxdEntry[]; // status → backlog
  stats: {
    totalWatched: number;
    totalWatchlist: number;
    withRatings: number;
    withReviews: number;
    withCustomLists: number;
    customListNames: string[];
    dateRange?: { earliest: string; latest: string };
  };
}

// ── CSV Parser ───────────────────────────────────────────────────────────────

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return [];

  // Parse header — handle quoted headers
  const headers = parseCSVLine(lines[0]);

  return lines.slice(1).map((line) => {
    const values = parseCSVLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      row[header.trim()] = (values[i] || "").trim();
    });
    return row;
  });
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++; // skip escaped quote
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

// ── Rating Conversion ────────────────────────────────────────────────────────

/** Convert Letterboxd 0.5-5 scale → 1-10 scale */
function convertRating(letterboxdRating: number): number {
  // 0.5 → 1, 1 → 2, 1.5 → 3, 2 → 4, 2.5 → 5, 3 → 6, 3.5 → 7, 4 → 8, 4.5 → 9, 5 → 10
  return Math.round(letterboxdRating * 2);
}

// ── Individual File Parsers ──────────────────────────────────────────────────

function parseDiary(csv: string): Map<string, LetterboxdEntry> {
  const rows = parseCSV(csv);
  const map = new Map<string, LetterboxdEntry>();

  for (const row of rows) {
    const name = row["Name"] || row["name"] || "";
    const year = row["Year"] || row["year"] || "";
    if (!name) continue;

    const key = `${name.toLowerCase()}__${year}`;
    const rawRating = parseFloat(row["Rating"] || row["rating"] || "0");
    const existing = map.get(key);

    const entry: LetterboxdEntry = {
      name,
      year,
      rating: rawRating > 0 ? convertRating(rawRating) : existing?.rating,
      originalRating: rawRating > 0 ? rawRating : existing?.originalRating,
      date: row["Watched Date"] || row["Date"] || row["date"] || existing?.date,
      rewatch: (row["Rewatch"] || "").toLowerCase() === "yes" || existing?.rewatch,
      tags: row["Tags"] ? row["Tags"].split(",").map((t) => t.trim()).filter(Boolean) : existing?.tags,
      review: row["Review"] || row["review"] || existing?.review,
      letterboxdUri: row["Letterboxd URI"] || existing?.letterboxdUri,
    };

    // Keep the entry with the highest rating
    if (!existing || (entry.rating || 0) > (existing.rating || 0)) {
      map.set(key, entry);
    }
  }

  return map;
}

function parseRatings(csv: string): Map<string, LetterboxdEntry> {
  const rows = parseCSV(csv);
  const map = new Map<string, LetterboxdEntry>();

  for (const row of rows) {
    const name = row["Name"] || row["name"] || "";
    const year = row["Year"] || row["year"] || "";
    if (!name) continue;

    const key = `${name.toLowerCase()}__${year}`;
    const rawRating = parseFloat(row["Rating"] || row["rating"] || "0");

    if (rawRating > 0) {
      map.set(key, {
        name,
        year,
        rating: convertRating(rawRating),
        originalRating: rawRating,
        date: row["Date"] || row["date"] || undefined,
        letterboxdUri: row["Letterboxd URI"] || undefined,
      });
    }
  }

  return map;
}

function parseWatched(csv: string): Map<string, LetterboxdEntry> {
  const rows = parseCSV(csv);
  const map = new Map<string, LetterboxdEntry>();

  for (const row of rows) {
    const name = row["Name"] || row["name"] || "";
    const year = row["Year"] || row["year"] || "";
    if (!name) continue;

    const key = `${name.toLowerCase()}__${year}`;
    map.set(key, {
      name,
      year,
      date: row["Date"] || row["date"] || undefined,
      letterboxdUri: row["Letterboxd URI"] || undefined,
    });
  }

  return map;
}

function parseWatchlist(csv: string): LetterboxdEntry[] {
  const rows = parseCSV(csv);
  return rows
    .filter((row) => row["Name"] || row["name"])
    .map((row) => ({
      name: row["Name"] || row["name"] || "",
      year: row["Year"] || row["year"] || "",
      date: row["Date"] || row["date"] || undefined,
      letterboxdUri: row["Letterboxd URI"] || undefined,
    }));
}

function parseReviews(csv: string): Map<string, string> {
  const rows = parseCSV(csv);
  const map = new Map<string, string>();

  for (const row of rows) {
    const name = row["Name"] || row["name"] || "";
    const year = row["Year"] || row["year"] || "";
    const review = row["Review"] || row["review"] || "";
    if (!name || !review) continue;

    const key = `${name.toLowerCase()}__${year}`;
    map.set(key, review);
  }

  return map;
}

/**
 * Letterboxd lists are stored as `lists/<slug>.csv` inside the ZIP.
 * Each list CSV typically has a 4-line metadata header (Date, Name, Tags, URL, Description),
 * a blank line, then a film table with columns: Position, Name, Year, URL.
 *
 * Returns a map: filmKey → array of list names the film appears in.
 */
function parseListCSV(csv: string, fallbackName: string): { listName: string; entries: { name: string; year: string }[] } {
  const lines = csv.split(/\r?\n/);
  let listName = fallbackName;
  let filmTableStart = 0;

  // Detect metadata header: first two lines are usually field labels + values
  // Look for a "Name" metadata line (single-column "Name" header followed by list name)
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const line = lines[i];
    const metaHeader = lines[i - 1] || "";
    if (/^Name\b/.test(metaHeader) && line && !/^Position\b/i.test(line)) {
      // Previous line was a metadata header row, this is the values row
      const values = parseCSVLine(line);
      // "Name" is typically the 2nd column in Letterboxd list meta
      if (values.length >= 2 && values[1]) {
        listName = values[1].trim() || fallbackName;
      }
    }
    if (/^Position\b/i.test(line)) {
      filmTableStart = i;
      break;
    }
  }

  if (filmTableStart === 0) {
    // No metadata header — treat entire CSV as the film table
    const rows = parseCSV(csv);
    return {
      listName,
      entries: rows
        .filter((r) => r["Name"] || r["name"])
        .map((r) => ({ name: r["Name"] || r["name"] || "", year: r["Year"] || r["year"] || "" })),
    };
  }

  const filmTableCSV = lines.slice(filmTableStart).join("\n");
  const rows = parseCSV(filmTableCSV);
  return {
    listName,
    entries: rows
      .filter((r) => r["Name"] || r["name"])
      .map((r) => ({ name: r["Name"] || r["name"] || "", year: r["Year"] || r["year"] || "" })),
  };
}

function slugToTitle(slug: string): string {
  return slug
    .replace(/\.csv$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

// ── Main ZIP Parser ──────────────────────────────────────────────────────────

export async function parseLetterboxdZip(file: File): Promise<LetterboxdImportResult> {
  const zip = await JSZip.loadAsync(file);

  // Read all available CSV files from the ZIP
  const readFile = async (name: string): Promise<string | null> => {
    const entry = zip.file(name);
    if (!entry) return null;
    return entry.async("text");
  };

  const [diaryCSV, ratingsCSV, watchedCSV, watchlistCSV, reviewsCSV] = await Promise.all([
    readFile("diary.csv"),
    readFile("ratings.csv"),
    readFile("watched.csv"),
    readFile("watchlist.csv"),
    readFile("reviews.csv"),
  ]);

  // Parse individual files
  const diaryMap = diaryCSV ? parseDiary(diaryCSV) : new Map<string, LetterboxdEntry>();
  const ratingsMap = ratingsCSV ? parseRatings(ratingsCSV) : new Map<string, LetterboxdEntry>();
  const watchedMap = watchedCSV ? parseWatched(watchedCSV) : new Map<string, LetterboxdEntry>();
  const watchlist = watchlistCSV ? parseWatchlist(watchlistCSV) : [];
  const reviewsMap = reviewsCSV ? parseReviews(reviewsCSV) : new Map<string, string>();

  // Parse user-created lists from `lists/*.csv`
  const listsByFilm = new Map<string, Set<string>>(); // filmKey → list names
  const allListNames = new Set<string>();
  const listFiles = Object.keys(zip.files).filter(
    (path) => /^lists\/.+\.csv$/i.test(path) && !zip.files[path].dir
  );
  for (const path of listFiles) {
    const csv = await zip.file(path)?.async("text");
    if (!csv) continue;
    const fallback = slugToTitle(path.replace(/^lists\//i, ""));
    const { listName, entries } = parseListCSV(csv, fallback);
    if (!listName) continue;
    allListNames.add(listName);
    for (const e of entries) {
      if (!e.name) continue;
      const key = `${e.name.toLowerCase()}__${e.year}`;
      let set = listsByFilm.get(key);
      if (!set) {
        set = new Set<string>();
        listsByFilm.set(key, set);
      }
      set.add(listName);
    }
  }

  // Merge all watched sources (diary > ratings > watched)
  const mergedWatched = new Map<string, LetterboxdEntry>();

  // Start with watched.csv (base layer)
  for (const [key, entry] of watchedMap) {
    mergedWatched.set(key, { ...entry });
  }

  // Overlay ratings.csv (adds ratings)
  for (const [key, entry] of ratingsMap) {
    const existing = mergedWatched.get(key);
    if (existing) {
      mergedWatched.set(key, {
        ...existing,
        rating: entry.rating ?? existing.rating,
        originalRating: entry.originalRating ?? existing.originalRating,
      });
    } else {
      mergedWatched.set(key, { ...entry });
    }
  }

  // Overlay diary.csv (richest data — date, tags, rewatch, review)
  for (const [key, entry] of diaryMap) {
    const existing = mergedWatched.get(key);
    if (existing) {
      mergedWatched.set(key, {
        ...existing,
        ...entry,
        // Keep higher rating
        rating: Math.max(entry.rating || 0, existing.rating || 0) || undefined,
        originalRating: Math.max(entry.originalRating || 0, existing.originalRating || 0) || undefined,
      });
    } else {
      mergedWatched.set(key, { ...entry });
    }
  }

  // Attach reviews
  for (const [key, review] of reviewsMap) {
    const existing = mergedWatched.get(key);
    if (existing) {
      existing.review = review;
    }
  }

  // Attach custom lists (and create entries for list-only films, so user can still get them imported)
  for (const [key, listSet] of listsByFilm) {
    const lists = Array.from(listSet);
    const existing = mergedWatched.get(key);
    if (existing) {
      existing.customLists = lists;
    }
    // Note: films that appear ONLY in custom lists (not watched/diary/ratings) are deliberately
    // not auto-added to "watched" — those are user curation, not viewing history.
  }

  // Convert to arrays
  const watchedArray = Array.from(mergedWatched.values());

  // Calculate stats
  const withRatings = watchedArray.filter((e) => e.rating && e.rating > 0).length;
  const withReviews = watchedArray.filter((e) => e.review).length;
  const withCustomLists = watchedArray.filter((e) => e.customLists && e.customLists.length > 0).length;
  const dates = watchedArray.filter((e) => e.date).map((e) => e.date!).sort();
  const dateRange =
    dates.length > 0
      ? { earliest: dates[0], latest: dates[dates.length - 1] }
      : undefined;

  return {
    watched: watchedArray.sort((a, b) => (b.rating || 0) - (a.rating || 0)),
    watchlist,
    stats: {
      totalWatched: watchedArray.length,
      totalWatchlist: watchlist.length,
      withRatings,
      withReviews,
      withCustomLists,
      customListNames: Array.from(allListNames),
      dateRange,
    },
  };
}
