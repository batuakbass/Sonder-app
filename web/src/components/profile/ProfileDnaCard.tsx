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
      <div className="rounded-2xl bg-white/5 p-6 text-white/50">
        DNA verisi yok
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white/5 p-6">
      <h2 className="text-lg font-semibold mb-4">DNA Özeti</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Object.entries(radarAxes).map(([key, val]) => {
          const numVal = typeof val === "number" ? val : 0;
          return (
            <div key={key}>
              <p className="text-xs text-white/50 capitalize">{key}</p>
              <div className="h-1.5 bg-white/5 rounded-full overflow-hidden mt-1">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-purple-400"
                  style={{ width: `${(numVal / 10) * 100}%` }}
                />
              </div>
              <p className="text-xs text-white/70 mt-0.5">
                {numVal.toFixed(1)}/10
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
