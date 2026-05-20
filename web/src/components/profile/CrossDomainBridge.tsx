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
      <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6 text-[#6B7280]" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
        Cross-domain bağlantısı bulunamadı.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF]">
        Cross-Domain Bağlantıları
      </h3>
      {bridges.map((b, i) => (
        <div key={i} className="rounded-2xl bg-white border border-[#E5E7EB] p-6" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
          <p className="text-[#6B7280]">
            <span className="text-[#111827] font-medium capitalize">
              {b.sourceScope}
            </span>{" "}
            zevkin
            <span className="text-[#111827] font-medium capitalize">
              {" "}
              {b.targetScope}
            </span>{" "}
            zevkin ile
            <span className="text-[#D4B886] font-semibold">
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
