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
  return (
    <div className="rounded-2xl bg-white/5 p-6">
      <h3 className="text-sm uppercase tracking-wider text-white/50 mb-4">
        {title}
      </h3>
      {persons.length === 0 ? (
        <p className="text-white/40 text-sm">Henüz yeterli veri yok.</p>
      ) : (
        <ul className="space-y-3">
          {persons.map((p) => (
            <li key={p.extId} className="flex items-center gap-3">
              <a
                href={`/people/${type}/${p.extId}`}
                className="flex items-center gap-3 flex-1 hover:bg-white/5 rounded-lg p-1 -m-1 transition"
              >
                {p.avatar ? (
                  <img
                    src={p.avatar}
                    alt={p.name}
                    className="w-10 h-10 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                    <span className="text-white/30 text-xs">?</span>
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white truncate">{p.name}</p>
                  <div className="h-1 bg-white/5 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-emerald-400"
                      style={{
                        width: `${Math.min(100, p.affinityScore * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <span className="text-xs text-white/40">{p.workCount}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
