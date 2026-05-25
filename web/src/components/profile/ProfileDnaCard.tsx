"use client";

import { m } from "framer-motion";

interface Props {
  radarAxes: Record<string, number> | null;
  dominantTags?: {
    atmosphere?: string[];
    themes?: string[];
    cinematography?: string[];
  };
}

// Kategori → görsel: Material Symbol icon adı + barın hex renk başlangıcı
const AXIS_VISUALS: Record<string, { icon: string; from: string; to: string; label: string }> = {
  pacing: { icon: "speed", from: "#D4B886", to: "#F4D9A5", label: "Tempo" },
  mood: { icon: "mood", from: "#A78BFA", to: "#C4B5FD", label: "Pozitiflik" },
  complexity: { icon: "psychology", from: "#60A5FA", to: "#93C5FD", label: "Karmaşıklık" },
  visuality: { icon: "visibility", from: "#F472B6", to: "#FBCFE8", label: "Görsellik" },
  dialogueDensity: { icon: "forum", from: "#34D399", to: "#86EFAC", label: "Diyalog" },
  narrativeLinearity: { icon: "timeline", from: "#FB923C", to: "#FED7AA", label: "Kronoloji" },
  emotionalIntensity: { icon: "favorite", from: "#F87171", to: "#FCA5A5", label: "Duygu" },
  realismLevel: { icon: "auto_awesome_motion", from: "#22D3EE", to: "#A5F3FC", label: "Gerçekçilik" },
};

function labelFor(key: string): string {
  return AXIS_VISUALS[key]?.label ?? key;
}

export default function ProfileDnaCard({ radarAxes }: Props) {
  if (!radarAxes) {
    return (
      <div
        className="rounded-2xl p-6"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          color: "var(--text-secondary)",
          boxShadow: "var(--shadow-card, 0 1px 4px oklch(0% 0 0 / 0.06))",
        }}
      >
        DNA verisi yok
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl p-6"
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        boxShadow: "var(--shadow-card, 0 1px 4px oklch(0% 0 0 / 0.06))",
      }}
    >
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
          DNA Özeti
        </h2>
        <span
          className="text-[10px] tracking-[0.18em] uppercase"
          style={{ color: "var(--text-tertiary)" }}
        >
          8 Boyut
        </span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Object.entries(radarAxes).map(([key, val], idx) => {
          const numVal = typeof val === "number" ? val : 0;
          const visual = AXIS_VISUALS[key] ?? {
            icon: "radio_button_unchecked",
            from: "#D4B886",
            to: "#F4D9A5",
            label: key,
          };
          const pct = Math.max(0, Math.min(100, (numVal / 10) * 100));
          return (
            <m.div
              key={key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: idx * 0.06, ease: "easeOut" }}
              className="rounded-xl px-2.5 py-2"
              style={{ background: "var(--bg)" }}
            >
              <div className="flex items-center gap-1.5 mb-1.5">
                <m.span
                  className="material-symbols-outlined"
                  style={{
                    fontSize: "14px",
                    color: visual.from,
                  }}
                  animate={{ rotate: [0, 6, -6, 0] }}
                  transition={{
                    duration: 2.4,
                    repeat: Infinity,
                    delay: idx * 0.25,
                    ease: "easeInOut",
                  }}
                >
                  {visual.icon}
                </m.span>
                <p
                  className="text-[10px] tracking-[0.1em] uppercase font-medium"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  {labelFor(key)}
                </p>
              </div>
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: "var(--pill-active, #F1F5F9)" }}
              >
                <m.div
                  className="h-full rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.9, delay: idx * 0.06 + 0.1, ease: "easeOut" }}
                  style={{
                    background: `linear-gradient(90deg, ${visual.from}, ${visual.to})`,
                    boxShadow: `0 0 8px ${visual.from}40`,
                  }}
                />
              </div>
              <p
                className="text-[11px] mt-1 tabular-nums font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                {numVal.toFixed(1)}
                <span className="opacity-50">/10</span>
              </p>
            </m.div>
          );
        })}
      </div>
    </div>
  );
}
