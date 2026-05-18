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
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-white/50 mb-4">
        Abone Olduğum Platformlar
      </h3>
      {loading ? (
        <p className="text-white/40 text-sm">Yükleniyor…</p>
      ) : (
        <div className="space-y-3">
          {PLATFORMS.map((platform) => (
            <label key={platform} className="flex items-center gap-3 cursor-pointer group">
              <input
                type="checkbox"
                checked={selected.includes(platform)}
                onChange={() => toggle(platform)}
                className="w-4 h-4 accent-white rounded"
              />
              <span className="text-white/90 text-sm group-hover:text-white transition">
                {platform}
              </span>
            </label>
          ))}
          <div className="pt-2 flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="px-4 py-1.5 text-sm rounded-lg bg-white/10 hover:bg-white/20 text-white/90 transition disabled:opacity-50"
            >
              {saving ? "Kaydediliyor…" : "Kaydet"}
            </button>
            {saved && (
              <span className="text-xs text-green-400">Kaydedildi</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
