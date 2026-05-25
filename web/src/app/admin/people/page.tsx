/**
 * /admin/people — Kişi Veritabanı Özeti
 *
 * Server component. person_signatures tablosundan okur.
 * - COUNT by type + AVG source_count
 * - Top 20 yönetmen (ORDER BY source_count DESC)
 * - Top 20 sanatçı (ORDER BY source_count DESC)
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

// ─── Veri tipleri ──────────────────────────────────────────────────────────────

interface PersonRow {
  person_type: string;
  ext_id: string;
  name: string;
  source_count: number | null;
}

interface TypeSummaryRow {
  person_type: string;
  count: number;
  avg_source_count: number | null;
}

// ─── Yardımcı ─────────────────────────────────────────────────────────────────

function personTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    director: "Yönetmen",
    artist: "Sanatçı",
    author: "Yazar",
    actor: "Oyuncu",
  };
  return labels[type] ?? type;
}

function personTypeBadgeColor(type: string): string {
  const colors: Record<string, string> = {
    director: "bg-indigo-900/50 text-indigo-300 border-indigo-800",
    artist: "bg-pink-900/50 text-pink-300 border-pink-800",
    author: "bg-amber-900/50 text-amber-300 border-amber-800",
    actor: "bg-emerald-900/50 text-emerald-300 border-emerald-800",
  };
  return colors[type] ?? "bg-zinc-800 text-zinc-300 border-zinc-700";
}

// ─── UI bileşenleri ───────────────────────────────────────────────────────────

function PersonTable({
  title,
  people,
  type,
}: {
  title: string;
  people: PersonRow[];
  type: string;
}) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
        {title}
      </h2>
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900 text-left">
            <tr>
              <th className="px-4 py-3 font-medium uppercase tracking-wide text-zinc-400">
                #
              </th>
              <th className="px-4 py-3 font-medium uppercase tracking-wide text-zinc-400">
                İsim
              </th>
              <th className="px-4 py-3 font-medium uppercase tracking-wide text-zinc-400">
                Kaynak
              </th>
              <th className="px-4 py-3 font-medium uppercase tracking-wide text-zinc-400">
                Bağlantı
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800 bg-zinc-950">
            {people.length === 0 && (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-6 text-center text-zinc-500"
                >
                  Henüz kayıt yok
                </td>
              </tr>
            )}
            {people.map((person, i) => (
              <tr key={person.ext_id} className="hover:bg-zinc-900/50">
                <td className="px-4 py-3 text-zinc-500">{i + 1}</td>
                <td className="px-4 py-3 font-medium text-white">
                  {person.name}
                </td>
                <td className="px-4 py-3 text-zinc-300">
                  {person.source_count ?? "—"}
                </td>
                <td className="px-4 py-3">
                  <Link
                    href={`/people/${type}/${person.ext_id}`}
                    className="text-indigo-400 transition hover:text-indigo-300 hover:underline"
                  >
                    Profil →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ─── Sayfa ────────────────────────────────────────────────────────────────────

export default async function AdminPeoplePage() {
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

  // Tablo yoksa graceful fallback
  let directors: PersonRow[] = [];
  let artists: PersonRow[] = [];
  let typeSummary: TypeSummaryRow[] = [];

  if (sb) {
    const [dirRes, artRes, summaryRes] = await Promise.allSettled([
      sb
        .from("person_signatures")
        .select("person_type, ext_id, name, source_count")
        .eq("person_type", "director")
        .order("source_count", { ascending: false })
        .limit(20),
      sb
        .from("person_signatures")
        .select("person_type, ext_id, name, source_count")
        .eq("person_type", "artist")
        .order("source_count", { ascending: false })
        .limit(20),
      // Manuel GROUP BY emülasyonu — tüm kayıtları çek, JS'de grupla
      sb
        .from("person_signatures")
        .select("person_type, source_count"),
    ]);

    if (dirRes.status === "fulfilled" && dirRes.value?.data) {
      directors = dirRes.value.data as PersonRow[];
    }
    if (artRes.status === "fulfilled" && artRes.value?.data) {
      artists = artRes.value.data as PersonRow[];
    }

    // Özet hesapla
    if (summaryRes.status === "fulfilled" && summaryRes.value?.data) {
      const allRows = summaryRes.value.data as {
        person_type: string;
        source_count: number | null;
      }[];

      const grouped = new Map<
        string,
        { count: number; totalSource: number; nonNullCount: number }
      >();

      for (const row of allRows) {
        const existing = grouped.get(row.person_type) ?? {
          count: 0,
          totalSource: 0,
          nonNullCount: 0,
        };
        existing.count += 1;
        if (row.source_count !== null) {
          existing.totalSource += row.source_count;
          existing.nonNullCount += 1;
        }
        grouped.set(row.person_type, existing);
      }

      typeSummary = Array.from(grouped.entries()).map(([type, data]) => ({
        person_type: type,
        count: data.count,
        avg_source_count:
          data.nonNullCount > 0 ? data.totalSource / data.nonNullCount : null,
      }));

      typeSummary.sort((a, b) => b.count - a.count);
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
          <h1 className="text-2xl font-bold">Kişi Veritabanı</h1>
        </div>

        {/* Tür Özeti */}
        {typeSummary.length > 0 && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
              Türe Göre Özet
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {typeSummary.map((row) => (
                <div
                  key={row.person_type}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"
                >
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${personTypeBadgeColor(row.person_type)}`}
                  >
                    {personTypeLabel(row.person_type)}
                  </span>
                  <p className="mt-2 text-2xl font-bold text-white">
                    {row.count.toLocaleString("tr-TR")}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Ort. kaynak:{" "}
                    {row.avg_source_count !== null
                      ? row.avg_source_count.toFixed(1)
                      : "—"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Yönetmenler */}
        <PersonTable
          title="Top 20 Yönetmen"
          people={directors}
          type="director"
        />

        {/* Sanatçılar */}
        <PersonTable
          title="Top 20 Sanatçı"
          people={artists}
          type="artist"
        />
      </div>
    </main>
  );
}
