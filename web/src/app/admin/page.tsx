/**
 * /admin — Ana Admin Dashboard
 *
 * Server component. Auth + ADMIN_EMAILS allowlist kontrolü.
 * Yetkisiz erişimde 403 mesajı döner.
 *
 * FAZ 6.5 — Telemetri + A/B
 */

import Link from "next/link";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import FlushDnaCacheButton from "./FlushDnaCacheButton";

// ─── Auth & admin guard ────────────────────────────────────────────────────────

async function getAdminUser(): Promise<{ email: string } | null> {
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
    if (!user?.email) return null;

    const adminEmails =
      process.env.ADMIN_EMAILS?.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean) ?? [];

    if (adminEmails.length === 0 || !adminEmails.includes(user.email.toLowerCase())) {
      console.warn("[admin] erişim reddedildi:", { userEmail: user.email, allowed: adminEmails });
      return null;
    }

    return { email: user.email };
  } catch {
    return null;
  }
}

// ─── Veri tipleri ──────────────────────────────────────────────────────────────

interface RecommendationMetricRow {
  source: string;
  action: string;
  variant: string | null;
  cnt: number;
  users: number;
}

interface VariantConversionRow {
  variant: string | null;
  conv_rate: number | null;
  shown_count: number;
}

// ─── Küçük UI bileşenleri ──────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </p>
      <p className="mt-2 text-3xl font-bold text-white">{value}</p>
      {sub && <p className="mt-1 text-sm text-zinc-400">{sub}</p>}
    </div>
  );
}

function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: (string | number | null)[][];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-800">
      <table className="w-full text-sm">
        <thead className="bg-zinc-900 text-left">
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-medium uppercase tracking-wide text-zinc-400"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800 bg-zinc-950">
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={headers.length}
                className="px-4 py-6 text-center text-zinc-500"
              >
                Veri yok
              </td>
            </tr>
          )}
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-zinc-900/50">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3 text-zinc-200">
                  {cell ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Sayfa ────────────────────────────────────────────────────────────────────

export default async function AdminPage() {
  const adminUser = await getAdminUser();

  if (!adminUser) {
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

  // ─── Paralel veri çekimi ─────────────────────────────────────────────────────

  const [eventsRes, convRes, dnaCountRes, coldStartRes, profileCountRes] =
    await Promise.allSettled([
      sb
        ? sb.from("admin_recommendation_metrics").select("source, action, variant, cnt, users")
        : Promise.resolve({ data: null }),
      sb
        ? sb.from("admin_variant_conversion").select("variant, conv_rate, shown_count")
        : Promise.resolve({ data: null }),
      sb
        ? sb.from("dna_profiles").select("*", { count: "exact", head: true })
        : Promise.resolve({ count: null }),
      sb
        ? sb.from("cold_start_pool").select("scope")
        : Promise.resolve({ data: null }),
      sb
        ? sb.from("dna_profiles").select("id", { count: "exact", head: true })
        : Promise.resolve({ count: null }),
    ]);

  const events: RecommendationMetricRow[] =
    eventsRes.status === "fulfilled" && eventsRes.value?.data
      ? (eventsRes.value.data as RecommendationMetricRow[])
      : [];

  const conversions: VariantConversionRow[] =
    convRes.status === "fulfilled" && convRes.value?.data
      ? (convRes.value.data as VariantConversionRow[])
      : [];

  // Total events (7 gün)
  const totalEvents = events.reduce((sum, r) => sum + Number(r.cnt), 0);

  // Aktif variant (en yüksek shown count)
  const activeVariant =
    conversions.length > 0
      ? conversions.reduce((best, row) =>
          (row.shown_count ?? 0) > (best.shown_count ?? 0) ? row : best
        ).variant ?? "—"
      : "—";

  // Cold-start pool boyutu
  let coldStartTotal = 0;
  if (coldStartRes.status === "fulfilled" && coldStartRes.value?.data) {
    coldStartTotal = (coldStartRes.value.data as { scope: string }[]).length;
  }

  // DNA profil sayısı
  const dnaProfileCount =
    profileCountRes.status === "fulfilled"
      ? (profileCountRes.value as { count: number | null }).count ?? 0
      : 0;

  // Events tablosu satırları
  const eventRows: (string | number | null)[][] = events.map((r) => [
    r.variant ?? "—",
    r.source,
    r.action,
    r.cnt,
    r.users,
  ]);

  // Conversion tablosu satırları
  const convRows: (string | number | null)[][] = conversions.map((r) => [
    r.variant ?? "—",
    r.conv_rate !== null ? `${(r.conv_rate * 100).toFixed(1)}%` : "—",
    r.shown_count,
  ]);

  return (
    <main className="min-h-screen bg-zinc-950 px-4 py-8 text-white md:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        {/* Başlık */}
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">Admin Paneli</h1>
          <span className="rounded-full bg-zinc-800 px-3 py-1 text-xs text-zinc-400">
            {adminUser.email}
          </span>
        </div>

        {/* Özet Kartlar */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Genel Bakış
          </h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatCard
              label="Toplam Event (7g)"
              value={totalEvents.toLocaleString("tr-TR")}
            />
            <StatCard label="Aktif Variant" value={activeVariant} />
            <StatCard
              label="Cold-Start Havuzu"
              value={coldStartTotal.toLocaleString("tr-TR")}
              sub="toplam öğe"
            />
            <StatCard
              label="DNA Profili"
              value={dnaProfileCount.toLocaleString("tr-TR")}
            />
          </div>
        </section>

        {/* Recommendation Events */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Öneri Eventleri (Son 7 Gün)
          </h2>
          <Table
            headers={["Variant", "Kaynak", "Aksiyon", "Sayı", "Kullanıcı"]}
            rows={eventRows}
          />
        </section>

        {/* Variant Dönüşüm */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Variant Dönüşüm Oranı (Son 14 Gün)
          </h2>
          <Table
            headers={["Variant", "Dönüşüm Oranı", "Gösterim"]}
            rows={convRows}
          />
        </section>

        {/* DNA Cache Yönetimi */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            DNA Cache Yönetimi
          </h2>
          <FlushDnaCacheButton />
        </section>

        {/* Alt Linkler */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Detay Sayfaları
          </h2>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/admin/dna-quality"
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
            >
              DNA Kalitesi
            </Link>
            <Link
              href="/admin/people"
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
            >
              Kişiler
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
