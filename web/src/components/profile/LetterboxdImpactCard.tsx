interface Stats {
  totalRatings: number;
  avgRating: number;
  topGenres: string[];
  decadeDistribution: Record<string, number>;
}

interface Props {
  stats: Stats | null;
}

export default function LetterboxdImpactCard({ stats }: Props) {
  if (!stats || stats.totalRatings === 0) return null;

  const maxCount = Math.max(...Object.values(stats.decadeDistribution), 1);

  return (
    <div className="rounded-2xl bg-white/5 p-6">
      <h3 className="text-sm uppercase tracking-wider text-white/50 mb-3">
        Letterboxd Etkisi
      </h3>
      <p className="text-white/80">
        <span className="text-white font-semibold">{stats.totalRatings}</span>{" "}
        değerlendirmenden öğrendik. Ortalaman{" "}
        <span className="text-white font-semibold">
          {stats.avgRating.toFixed(1)}/10
        </span>
        .
      </p>
      {stats.topGenres.length > 0 && (
        <p className="text-sm text-white/70 mt-2">
          En sevdiğin türler:{" "}
          <span className="text-white">{stats.topGenres.join(", ")}</span>
        </p>
      )}
      <div className="mt-4 space-y-1">
        {Object.entries(stats.decadeDistribution)
          .sort()
          .map(([d, c]) => (
            <div key={d} className="flex items-center gap-2 text-xs">
              <span className="w-10 text-white/50">{d}</span>
              <div className="flex-1 h-2 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-cyan-400/60"
                  style={{ width: `${(c / maxCount) * 100}%` }}
                />
              </div>
              <span className="text-white/40 w-8 text-right">{c}</span>
            </div>
          ))}
      </div>
    </div>
  );
}
