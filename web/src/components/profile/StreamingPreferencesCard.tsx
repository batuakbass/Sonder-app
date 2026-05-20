"use client";

import { useEffect, useState } from "react";

const PLATFORMS = [
  "Netflix",
  "Amazon Prime Video",
  "Disney Plus",
  "BluTV",
  "MUBI",
  "Exxen",
] as const;

export default function StreamingPreferencesCard() {
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/user/streaming-prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { streaming_providers?: string[] } | null) => {
        if (data?.streaming_providers) setSelected(data.streaming_providers);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function toggle(platform: string) {
    setSelected((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    try {
      await fetch("/api/user/streaming-prefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ streaming_providers: selected }),
      });
      setSaved(true);
    } catch {
      // ignore
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5" style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}>
      <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF] mb-4">
        Abone Olduğum Platformlar
      </h3>
      {loading ? (
        <p className="text-[#9CA3AF] text-sm">Yükleniyor…</p>
      ) : (
        <div className="space-y-3">
          {PLATFORMS.map((platform) => (
            <label key={platform} className="flex items-center gap-3 cursor-pointer group">
              <input
                type="checkbox"
                checked={selected.includes(platform)}
                onChange={() => toggle(platform)}
                className="w-4 h-4 accent-[#D4B886] rounded"
              />
              <span className="text-[#111827] text-sm group-hover:text-[#6B7280] transition">
                {platform}
              </span>
            </label>
          ))}
          <div className="pt-2 flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="px-4 py-1.5 text-sm rounded-lg bg-[#F1F5F9] hover:bg-[#E5E7EB] text-[#111827] transition disabled:opacity-50"
            >
              {saving ? "Kaydediliyor…" : "Kaydet"}
            </button>
            {saved && (
              <span className="text-xs text-green-600">Kaydedildi</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
