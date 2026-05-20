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
    <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
      <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF] mb-3">
        Letterboxd Etkisi
      </h3>
      <p className="text-[#6B7280]">
        <span className="text-[#111827] font-semibold">{stats.totalRatings}</span>{" "}
        değerlendirmenden öğrendik. Ortalaman{" "}
        <span className="text-[#111827] font-semibold">
          {stats.avgRating.toFixed(1)}/10
        </span>
        .
      </p>
      {stats.topGenres.length > 0 && (
        <p className="text-sm text-[#6B7280] mt-2">
          En sevdiğin türler:{" "}
          <span className="text-[#111827]">{stats.topGenres.join(", ")}</span>
        </p>
      )}
      <div className="mt-4 space-y-1">
        {Object.entries(stats.decadeDistribution)
          .sort()
          .map(([d, c]) => (
            <div key={d} className="flex items-center gap-2 text-xs">
              <span className="w-10 text-[#6B7280]">{d}</span>
              <div className="flex-1 h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#D4B886]"
                  style={{ width: `${(c / maxCount) * 100}%` }}
                />
              </div>
              <span className="text-[#9CA3AF] w-8 text-right">{c}</span>
            </div>
          ))}
      </div>
    </div>
  );
}
