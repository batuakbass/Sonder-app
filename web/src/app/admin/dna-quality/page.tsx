/**
 * /admin/dna-quality — DNA Kalite Analizi
 *
 * Server component. admin_dna_quality view'ından okur.
 * Her media_type için kart: avg pacing / mood / complexity / visuality + sample count.
 * Inline SVG bar chart (4 bar × her media_type).
 *
 * FAZ 6.5 — Telemetri + A/B
 */

export const dynamic = "force-dynamic";
export const revalidate = 0;

import Link from "next/link";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// ─── Auth guard ────────────────────────────────────────────────────────────────

async function checkAdminAccess(): Promise<boolean> {
  const cookieStore = await cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {},
      },
    }
  );

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.email) return false;

    const adminEmails =
      process.env.ADMIN_EMAILS?.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean) ?? [];

    return adminEmails.length > 0 && adminEmails.includes(user.email.toLowerCase());
  } catch {
    return false;
  }
}

// ─── Veri tipi ────────────────────────────────────────────────────────────────

interface DnaQualityRow {
  media_type: string;
  avg_pacing: number | null;
  avg_mood: number | null;
  avg_complexity: number | null;
  avg_visuality: number | null;
  sample_count: number;
}

// ─── SVG Bar Chart ─────────────────────────────────────────────────────────────

const AXES: Array<{ key: keyof DnaQualityRow; label: string; color: string }> = [
  { key: "avg_pacing", label: "Tempo", color: "#6366f1" },
  { key: "avg_mood", label: "Mod", color: "#ec4899" },
  { key: "avg_complexity", label: "Karmaşıklık", color: "#f59e0b" },
  { key: "avg_visuality", label: "Görsellik", color: "#10b981" },
];

function BarChart({ row }: { row: DnaQualityRow }) {
  const barWidth = 40;
  const gap = 12;
  const maxHeight = 80;
  const totalWidth = AXES.length * (barWidth + gap) - gap + 20;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${maxHeight + 24}`}
      className="w-full"
      aria-label={`${row.media_type} DNA eksenleri`}
    >
      {AXES.map((axis, i) => {
        const rawVal = row[axis.key] as number | null;
        const val = rawVal ?? 0;
        const barH = Math.max(2, (val / 10) * maxHeight);
        const x = i * (barWidth + gap);
        const y = maxHeight - barH;

        return (
          <g key={axis.key}>
            <rect
              x={x}
              y={y}
              width={barWidth}
              height={barH}
              rx={4}
              fill={axis.color}
              opacity={0.85}
            />
            {/* Değer etiketi */}
            <text
              x={x + barWidth / 2}
              y={y - 4}
              textAnchor="middle"
              fontSize={10}
              fill="#e4e4e7"
            >
              {val > 0 ? val.toFixed(1) : "—"}
            </text>
            {/* Eksen etiketi */}
            <text
              x={x + barWidth / 2}
              y={maxHeight + 16}
              textAnchor="middle"
              fontSize={9}
              fill="#71717a"
            >
              {axis.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ─── Media type etiketleri ─────────────────────────────────────────────────────

function mediaTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    movie: "Film",
    series: "Dizi",
    music: "Müzik",
    book: "Kitap",
  };
  return labels[type] ?? type;
}

function mediaTypeBadgeColor(type: string): string {
  const colors: Record<string, string> = {
    movie: "bg-indigo-900/50 text-indigo-300 border-indigo-800",
    series: "bg-pink-900/50 text-pink-300 border-pink-800",
    music: "bg-amber-900/50 text-amber-300 border-amber-800",
    book: "bg-emerald-900/50 text-emerald-300 border-emerald-800",
  };
  return colors[type] ?? "bg-zinc-800 text-zinc-300 border-zinc-700";
}

// ─── Sayfa ────────────────────────────────────────────────────────────────────

export default async function DnaQualityPage() {
  const isAdmin = await checkAdminAccess();

  if (!isAdmin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950">
        <div className="rounded-xl border border-red-900 bg-red-950/30 p-8 text-center">
          <p className="text-lg font-semibold text-red-400">
            403 — Yetkisiz Erişim
          </p>
          <p className="mt-2 text-sm text-zinc-400">
            Bu sayfaya erişmek için admin yetkisi gerekiyor.
          </p>
        </div>
      </main>
    );
  }

  const sb = getSupabaseAdmin();

  let rows: DnaQualityRow[] = [];

  if (sb) {
    const { data, error } = await sb
      .from("admin_dna_quality")
      .select(
        "media_type, avg_pacing, avg_mood, avg_complexity, avg_visuality, sample_count"
      )
      .order("sample_count", { ascending: false });

    if (!error && data) {
      rows = data as DnaQualityRow[];
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 px-4 py-8 text-white md:px-8">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Başlık */}
        <div className="flex items-center gap-4">
          <Link
            href="/admin"
            className="text-sm text-zinc-400 transition hover:text-white"
          >
            ← Admin
          </Link>
          <h1 className="text-2xl font-bold">DNA Kalite Analizi</h1>
        </div>

        {rows.length === 0 && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-8 text-center text-zinc-400">
            Henüz DNA profili verisi yok.
          </div>
        )}

        {/* Her media_type için kart */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {rows.map((row) => (
            <div
              key={row.media_type}
              className="rounded-xl border border-zinc-800 bg-zinc-900 p-5"
            >
              {/* Başlık satırı */}
              <div className="mb-4 flex items-center justify-between">
                <span
                  className={`rounded-full border px-3 py-1 text-sm font-medium ${mediaTypeBadgeColor(row.media_type)}`}
                >
                  {mediaTypeLabel(row.media_type)}
                </span>
                <span className="text-xs text-zinc-500">
                  {row.sample_count.toLocaleString("tr-TR")} profil
                </span>
              </div>

              {/* Bar Chart */}
              <div className="mb-4">
                <BarChart row={row} />
              </div>

              {/* Sayısal özet */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {AXES.map((axis) => {
                  const val = row[axis.key] as number | null;
                  return (
                    <div key={axis.key} className="flex justify-between">
                      <span className="text-zinc-500">{axis.label}</span>
                      <span
                        className="font-medium"
                        style={{ color: axis.color }}
                      >
                        {val !== null ? val.toFixed(2) : "—"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
