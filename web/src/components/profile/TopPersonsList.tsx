"use client";

interface Person {
  extId: string;
  name: string;
  avatar?: string | null;
  affinityScore: number;
  workCount: number;
  /** Cross-domain için: yalnız film, yalnız dizi veya her ikisi */
  overlap?: "movies" | "series" | "both";
}

interface Props {
  title: string;
  persons: Person[];
  type: "director" | "actor";
  /** "movies" | "series" | "cross-domain" — sayısal etiketin görüntüsünü değiştirir */
  scope?: "movies" | "series" | "cross-domain" | "music";
}

export default function TopPersonsList({ title, persons, type, scope: _scope }: Props) {
  // type artık görsel rozet için tutulur; href her zaman /people/tmdb/[id] (search sayfasıyla aynı detay)
  void type;
  const scope = _scope;
  // Logaritmik ölçekleme: düşük farkları daha görünür yapar.
  // affinityScore 0–500+ aralığında olabilir; log ölçek ile barlar daha ayırt edici olur.
  const logScores = persons.map((p) => Math.log1p(p.affinityScore));
  const maxLog = logScores.length > 0 ? Math.max(...logScores, 0.01) : 1;

  return (
    <div
      className="rounded-2xl bg-white border border-[#E5E7EB] p-6"
      style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}
    >
      <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF] mb-4">
        {title}
      </h3>
      {persons.length === 0 ? (
        <p className="text-[#9CA3AF] text-sm">Henüz yeterli veri yok.</p>
      ) : (
        <ul className="space-y-3">
          {persons.map((p, idx) => {
            const logScore = logScores[idx];
            const widthPct = Math.max(12, Math.min(100, (logScore / maxLog) * 100));
            const overlapBadge =
              scope === "cross-domain" && p.overlap === "both"
                ? "🎬+📺"
                : scope === "cross-domain" && p.overlap === "movies"
                  ? "🎬"
                  : scope === "cross-domain" && p.overlap === "series"
                    ? "📺"
                    : null;
            const overlapBg =
              p.overlap === "both"
                ? "bg-emerald-50 border-emerald-200"
                : "bg-transparent border-transparent";
            const affinity = Math.round(p.affinityScore);
            return (
              <li key={p.extId} className="flex items-center gap-3">
                <span className="text-[11px] tabular-nums text-[#9CA3AF] w-5 text-right shrink-0">
                  {idx + 1}
                </span>
                <a
                  href={`/people/tmdb/${p.extId}`}
                  className={`flex items-center gap-3 flex-1 hover:bg-[#F8F9FA] rounded-lg p-1 -m-1 transition border ${overlapBg}`}
                >
                  {p.avatar ? (
                    <img
                      src={p.avatar}
                      alt={p.name}
                      className="w-10 h-10 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#F1F5F9] flex items-center justify-center">
                      <span className="text-[#9CA3AF] text-xs">?</span>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm text-[#111827] truncate">{p.name}</p>
                      {overlapBadge && (
                        <span
                          className="text-[9px] tracking-wide"
                          title={
                            p.overlap === "both"
                              ? "Hem film hem dizi izlemelerinde geçiyor"
                              : p.overlap === "movies"
                                ? "Sadece film izlemelerinde"
                                : "Sadece dizi izlemelerinde"
                          }
                        >
                          {overlapBadge}
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden mt-1">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          p.overlap === "both" ? "bg-emerald-500" : "bg-[#D4B886]"
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                  <div
                    className="flex flex-col items-end justify-center shrink-0 leading-tight"
                    title={`Affinity ${affinity} puan · ${p.workCount} eser`}
                  >
                    <span className="text-sm font-semibold text-[#111827] tabular-nums">
                      {affinity}
                    </span>
                    <span className="text-[10px] text-[#9CA3AF] tabular-nums">
                      {p.workCount} eser
                    </span>
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
