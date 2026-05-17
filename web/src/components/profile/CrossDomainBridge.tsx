interface Bridge {
  sourceScope: string;
  targetScope: string;
  similarity: number;
  exampleItems?: unknown[];
}

interface Props {
  bridges: Bridge[];
}

export default function CrossDomainBridge({ bridges }: Props) {
  if (!bridges.length) {
    return (
      <div className="rounded-2xl bg-white/5 p-6 text-white/50">
        Cross-domain bağlantısı bulunamadı.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm uppercase tracking-wider text-white/50">
        Cross-Domain Bağlantıları
      </h3>
      {bridges.map((b, i) => (
        <div key={i} className="rounded-2xl bg-white/5 p-6">
          <p className="text-white/80">
            <span className="text-white font-medium capitalize">
              {b.sourceScope}
            </span>{" "}
            zevkin
            <span className="text-white font-medium capitalize">
              {" "}
              {b.targetScope}
            </span>{" "}
            zevkin ile
            <span className="text-emerald-400 font-semibold">
              {" "}
              %{Math.round(b.similarity * 100)}
            </span>{" "}
            örtüşüyor.
          </p>
        </div>
      ))}
    </div>
  );
}
