import { getSupabaseAdmin } from "@/lib/supabase-admin";

export interface LetterboxdStats {
  totalRatings: number;
  avgRating: number;
  topGenres: string[];
  decadeDistribution: Record<string, number>;
}

export async function computeLetterboxdStats(userId: string): Promise<LetterboxdStats | null> {
  const client = getSupabaseAdmin();
  if (!client) return null;

  const { data, error } = await client
    .from("movies")
    .select("rating, year, genres")
    .eq("user_id", userId)
    .not("rating", "is", null);

  if (error || !data) return null;

  const totalRatings = data.length;
  const avgRating = totalRatings
    ? data.reduce((s, r: { rating: number | null }) => s + (r.rating ?? 0), 0) / totalRatings
    : 0;

  // Top genres (GROUP BY)
  const genreCount = new Map<string, number>();
  data.forEach((r: { genres: string[] | null }) => {
    (r.genres ?? []).forEach((g: string) => genreCount.set(g, (genreCount.get(g) ?? 0) + 1));
  });
  const topGenres = [...genreCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([g]) => g);

  // Decade distribution
  const decadeCount = new Map<string, number>();
  data.forEach((r: { year: number | null }) => {
    const y = r.year;
    if (!y) return;
    const decade = `${Math.floor(y / 10) * 10}s`;
    decadeCount.set(decade, (decadeCount.get(decade) ?? 0) + 1);
  });
  const decadeDistribution = Object.fromEntries(decadeCount.entries());

  return { totalRatings, avgRating, topGenres, decadeDistribution };
}
