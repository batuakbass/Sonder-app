"use client";

interface Person {
  extId: string;
  name: string;
  avatar?: string | null;
  affinityScore: number;
  workCount: number;
}

interface Props {
  title: string;
  persons: Person[];
  type: "director" | "actor";
}

export default function TopPersonsList({ title, persons, type }: Props) {
  // Logaritmik ölçekleme: düşük farkları daha görünür yapar.
  // affinityScore 0–500+ aralığında olabilir; log ölçek ile barlar daha ayırt edici olur.
  const logScores = persons.map((p) => Math.log1p(p.affinityScore));
  const maxLog = logScores.length > 0 ? Math.max(...logScores, 0.01) : 1;

  return (
    <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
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
            return (
              <li key={p.extId} className="flex items-center gap-3">
                <a
                  href={`/people/${type}/${p.extId}`}
                  className="flex items-center gap-3 flex-1 hover:bg-[#F8F9FA] rounded-lg p-1 -m-1 transition"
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
                    <p className="text-sm text-[#111827] truncate">{p.name}</p>
                    <div className="h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden mt-1">
                      <div
                        className="h-full bg-[#D4B886] rounded-full transition-all duration-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                  <span
                    className="text-xs text-[#9CA3AF] tabular-nums"
                    title={`Affinity: ${p.affinityScore.toFixed(0)} · ${p.workCount} eser`}
                  >
                    {p.workCount}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
