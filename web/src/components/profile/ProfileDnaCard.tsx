"use client";

interface Props {
  radarAxes: Record<string, number> | null;
  dominantTags?: {
    atmosphere?: string[];
    themes?: string[];
    cinematography?: string[];
  };
}

export default function ProfileDnaCard({ radarAxes }: Props) {
  if (!radarAxes) {
    return (
      <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6 text-[#6B7280]" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
        DNA verisi yok
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white border border-[#E5E7EB] p-6" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
      <h2 className="text-lg font-semibold text-[#111827] mb-4">DNA Özeti</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Object.entries(radarAxes).map(([key, val]) => {
          const numVal = typeof val === "number" ? val : 0;
          return (
            <div key={key}>
              <p className="text-xs text-[#6B7280] capitalize">{key}</p>
              <div className="h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden mt-1">
                <div
                  className="h-full bg-[#D4B886]"
                  style={{ width: `${(numVal / 10) * 100}%` }}
                />
              </div>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {numVal.toFixed(1)}/10
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
