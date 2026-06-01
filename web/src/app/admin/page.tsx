/**
 * /admin — Ana Admin Dashboard
 *
 * Server component. Auth + ADMIN_EMAILS allowlist kontrolü.
 * Yetkisiz erişimde detaylı hata teşhis (diagnostic) ekranı döner.
 *
 * FAZ 6.5 — Telemetri + A/B
 */

export const dynamic = "force-dynamic";
export const revalidate = 0;

import Link from "next/link";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import FlushDnaCacheButton from "./FlushDnaCacheButton";
import AdminActionButtons from "./AdminActionButtons";
import DataSyncButtons from "./DataSyncButtons";

// ─── Auth & admin guard ────────────────────────────────────────────────────────

type AdminAuthResult =
  | { success: true; email: string; id: string }
  | {
      success: false;
      reason: "no_session" | "not_in_whitelist" | "no_env_configured" | "error";
      userEmail?: string;
      allowedEmails?: string[];
    };

async function getAdminUser(): Promise<AdminAuthResult> {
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
    if (!user?.email) return { success: false, reason: "no_session" };

    const adminEmails =
      process.env.ADMIN_EMAILS?.split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean) ?? [];

    if (adminEmails.length === 0) {
      return { success: false, reason: "no_env_configured", userEmail: user.email };
    }

    if (!adminEmails.includes(user.email.toLowerCase())) {
      return {
        success: false,
        reason: "not_in_whitelist",
        userEmail: user.email,
        allowedEmails: adminEmails,
      };
    }

    return { success: true, email: user.email, id: user.id };
  } catch (err) {
    return { success: false, reason: "error" };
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
  color = "emerald",
}: {
  label: string;
  value: string | number;
  sub?: string;
  color?: "emerald" | "indigo" | "rose" | "amber";
}) {
  const borderColors = {
    emerald: "border-emerald-900/40 bg-emerald-950/10 hover:border-emerald-800/80",
    indigo: "border-indigo-900/40 bg-indigo-950/10 hover:border-indigo-800/80",
    rose: "border-rose-900/40 bg-rose-950/10 hover:border-rose-800/80",
    amber: "border-amber-900/40 bg-amber-950/10 hover:border-amber-800/80",
  };

  const textColors = {
    emerald: "text-emerald-400",
    indigo: "text-indigo-400",
    rose: "text-rose-400",
    amber: "text-amber-400",
  };

  return (
    <div className={`rounded-2xl border backdrop-blur-md p-6 transition-all duration-300 ${borderColors[color]}`}>
      <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">
        {label}
      </p>
      <p className={`mt-3 text-4xl font-extrabold tracking-tight ${textColors[color]}`}>
        {value}
      </p>
      {sub && <p className="mt-2 text-xs text-zinc-400 font-medium">{sub}</p>}
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-800/60 bg-zinc-950/60 backdrop-blur-xl p-6 shadow-2xl">
      <h2 className="mb-4 text-base font-bold tracking-wide text-zinc-300 border-b border-zinc-900 pb-3 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Table({
  headers,
  rows,
}: {
  headers: string[];
  rows: (string | number | null | React.ReactNode)[][];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/40">
      <table className="w-full text-sm">
        <thead className="bg-zinc-900/60 text-left">
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold uppercase tracking-wider text-xs text-zinc-400 border-b border-zinc-800/80"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-900/80">
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={headers.length}
                className="px-4 py-8 text-center text-zinc-500 font-medium italic"
              >
                Kayıt veya veri bulunmuyor
              </td>
            </tr>
          )}
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-zinc-900/30 transition-all duration-150">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3.5 text-zinc-300">
                  {cell ?? <span className="text-zinc-600">—</span>}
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
  const authResult = await getAdminUser();

  // ─── Yetkisiz Erişim - Detaylı Tanı Ekranı ──────────────────────────────────────
  if (!authResult.success) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <div className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-red-950/60 bg-zinc-900/40 backdrop-blur-2xl p-8 md:p-10 shadow-2xl">
          <div className="absolute -left-16 -top-16 h-36 w-36 rounded-full bg-red-600/10 blur-3xl" />
          <div className="absolute -right-16 -bottom-16 h-36 w-36 rounded-full bg-rose-600/10 blur-3xl" />
          
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-950/50 border border-red-800/50 text-red-500 shadow-lg">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            
            <h1 className="mt-6 text-2xl font-extrabold tracking-tight text-white">403 — Yetkisiz Erişim</h1>
            <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
              Kozmos Yönetim Paneline erişim engellendi. Bu sayfayı görüntülemek için sistem yöneticisi (admin) yetkilerine sahip olmanız gerekir.
            </p>
          </div>

          <div className="mt-8 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 text-left text-xs font-mono space-y-4">
            <div className="border-b border-zinc-900 pb-2">
              <span className="text-zinc-500 font-bold">Hata Durumu:</span>{" "}
              <span className="text-red-400">
                {authResult.reason === "no_session" && "Oturum Açılamadı / Cookies Yok"}
                {authResult.reason === "no_env_configured" && "Vercel ADMIN_EMAILS Eksik"}
                {authResult.reason === "not_in_whitelist" && "Email Listede Bulunamadı (403)"}
                {authResult.reason === "error" && "Beklenmeyen Sunucu Hatası"}
              </span>
            </div>

            <div>
              <span className="text-zinc-500 font-bold">Aktif Giriş Yapılan E-posta:</span>{" "}
              <span className="text-zinc-200">
                {authResult.userEmail ?? <span className="text-zinc-600 font-sans italic">"Giriş yapılmamış. Lütfen anasayfadan Google ile oturum açın."</span>}
              </span>
            </div>

            {authResult.reason === "not_in_whitelist" && (
              <div>
                <span className="text-zinc-500 font-bold">Tanımlı Admin Listesi:</span>{" "}
                <span className="text-indigo-400">
                  {authResult.allowedEmails?.join(", ") || "Tanımlanmamış"}
                </span>
              </div>
            )}

            <div className="rounded-lg bg-zinc-900 p-3 text-zinc-400 leading-relaxed font-sans text-xs border border-zinc-800">
              <span className="text-white font-semibold">Nasıl Çözülür?</span>
              {authResult.reason === "no_session" ? (
                <p className="mt-1">
                  Uygulamanın anasayfasında doğru Gmail hesabınızla Google ile Giriş yapın ve ardından bu sayfayı tekrar yenileyin.
                </p>
              ) : (
                <p className="mt-1">
                  Vercel projenizin Dashboard panelinde <strong>Environment Variables</strong> sekmesine gidin. <strong>ADMIN_EMAILS</strong> anahtarını oluşturup değer olarak kendi e-postanızı (örn: <code>batuhanakbas33@gmail.com</code>) girin. Kaydedip projenizi yeniden deploy edin.
                </p>
              )}
            </div>
          </div>

          <div className="mt-8 flex justify-center gap-4 text-sm font-semibold">
            <Link
              href="/"
              className="rounded-xl bg-zinc-800 px-5 py-2.5 text-zinc-200 hover:bg-zinc-700 hover:text-white transition-all duration-200"
            >
              Anasayfaya Dön
            </Link>
            {authResult.userEmail && (
              <Link
                href="/admin"
                className="rounded-xl border border-indigo-800/80 bg-indigo-950/20 px-5 py-2.5 text-indigo-400 hover:bg-indigo-950/40 hover:text-indigo-300 transition-all duration-200"
              >
                Tekrar Dene
              </Link>
            )}
          </div>
        </div>
      </main>
    );
  }

  const sb = getSupabaseAdmin();

  // ─── Paralel Veri Çekimi ──────────────────────────────────────────────────────

  const [
    eventsRes,
    convRes,
    coldStartRes,
    profileCountRes,
    usersListRes,
    allMoviesRes,
    allSeriesRes,
    recentJobsRes,
    recentBgJobsRes,
  ] = await Promise.allSettled([
    sb
      ? sb.from("admin_recommendation_metrics").select("source, action, variant, cnt, users")
      : Promise.resolve({ data: null }),
    sb
      ? sb.from("admin_variant_conversion").select("variant, conv_rate, shown_count")
      : Promise.resolve({ data: null }),
    sb ? sb.from("cold_start_pool").select("scope") : Promise.resolve({ data: null }),
    sb
      ? sb.from("dna_profiles").select("id", { count: "exact", head: true })
      : Promise.resolve({ count: null }),
    sb ? sb.auth.admin.listUsers() : Promise.resolve({ data: { users: [] }, error: null }),
    sb ? sb.from("movies").select("user_id, tmdb_id, dna") : Promise.resolve({ data: [] }),
    sb ? sb.from("series").select("user_id, tmdb_id, dna") : Promise.resolve({ data: [] }),
    sb
      ? sb
          .from("jobs")
          .select("id, kind, status, payload, error, finished_at, created_at")
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    sb
      ? sb
          .from("background_jobs")
          .select("id, kind, status, payload, error, created_at, updated_at")
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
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

  // Aktif variant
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

  // ─── Kullanıcı Listesi & Kütüphane İstatistikleri Hesaplama ─────────────────────
  let usersList: any[] = [];
  if (usersListRes.status === "fulfilled" && usersListRes.value?.data?.users) {
    usersList = usersListRes.value.data.users;
  }

  const allMovies =
    allMoviesRes.status === "fulfilled" && allMoviesRes.value?.data
      ? (allMoviesRes.value.data as any[])
      : [];
  const allSeries =
    allSeriesRes.status === "fulfilled" && allSeriesRes.value?.data
      ? (allSeriesRes.value.data as any[])
      : [];

  const userStats = usersList.map((usr) => {
    const usrMovies = allMovies.filter((m) => m.user_id === usr.id);
    const usrSeries = allSeries.filter((s) => s.user_id === usr.id);

    const mCount = usrMovies.length;
    const sCount = usrSeries.length;

    const mWithDna = usrMovies.filter((m) => m.dna !== null).length;
    const sWithDna = usrSeries.filter((s) => s.dna !== null).length;

    const total = mCount + sCount;
    const totalDna = mWithDna + sWithDna;
    const coverage = total > 0 ? Math.round((totalDna / total) * 100) : 0;

    return {
      id: usr.id,
      email: usr.email ?? "—",
      createdAt: usr.created_at ? new Date(usr.created_at).toLocaleDateString("tr-TR") : "—",
      lastSignIn: usr.last_sign_in_at ? new Date(usr.last_sign_in_at).toLocaleDateString("tr-TR") : "—",
      moviesCount: mCount,
      seriesCount: sCount,
      moviesWithDna: mWithDna,
      seriesWithDna: sWithDna,
      dnaCoverage: coverage,
    };
  });

  const userRows = userStats.map((usr) => [
    <div className="flex flex-col">
      <span className="font-semibold text-white text-xs sm:text-sm">{usr.email}</span>
      <span className="text-[10px] text-zinc-500 font-mono mt-0.5">{usr.id}</span>
    </div>,
    <div className="flex flex-col text-xs">
      <div><span className="text-zinc-500">Kayıt:</span> {usr.createdAt}</div>
      <div className="mt-0.5"><span className="text-zinc-500">Giriş:</span> {usr.lastSignIn}</div>
    </div>,
    <div className="flex flex-col text-xs font-semibold">
      <div className="text-indigo-400">Film: {usr.moviesCount} <span className="text-zinc-500 font-normal">({usr.moviesWithDna} DNA)</span></div>
      <div className="text-pink-400 mt-0.5">Dizi: {usr.seriesCount} <span className="text-zinc-500 font-normal">({usr.seriesWithDna} DNA)</span></div>
    </div>,
    <div className="flex items-center gap-2">
      <div className="w-12 bg-zinc-800 rounded-full h-2 overflow-hidden border border-zinc-700/50">
        <div
          className={`h-full rounded-full ${
            usr.dnaCoverage > 80
              ? "bg-emerald-500"
              : usr.dnaCoverage > 40
              ? "bg-amber-500"
              : "bg-red-500"
          }`}
          style={{ width: `${usr.dnaCoverage}%` }}
        />
      </div>
      <span className="text-xs font-extrabold text-white">{usr.dnaCoverage}%</span>
    </div>,
    <AdminActionButtons userId={usr.id} userEmail={usr.email} />,
  ]);

  // ─── Arka Plan İş Takip Logları ───────────────────────────────────────────────
  const recentJobs =
    recentJobsRes.status === "fulfilled" && recentJobsRes.value?.data
      ? (recentJobsRes.value.data as any[])
      : [];

  const recentBgJobs =
    recentBgJobsRes.status === "fulfilled" && recentBgJobsRes.value?.data
      ? (recentBgJobsRes.value.data as any[])
      : [];

  const mergedJobs = [
    ...recentJobs.map((j) => ({
      id: j.id,
      system: "Müşteri Eşitleme",
      kind: j.kind,
      status: j.status,
      error: j.error,
      createdAt: j.created_at,
      payload: j.payload,
    })),
    ...recentBgJobs.map((j) => ({
      id: j.id,
      system: "Arka Plan (Inngest)",
      kind: j.kind,
      status: j.status,
      error: j.error,
      createdAt: j.created_at,
      payload: j.payload,
    })),
  ]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10);

  const jobStatusBadge = (status: string) => {
    const colors: Record<string, string> = {
      completed: "bg-emerald-950/50 text-emerald-400 border-emerald-800/60",
      success: "bg-emerald-950/50 text-emerald-400 border-emerald-800/60",
      running: "bg-blue-950/50 text-blue-400 border-blue-800/60 animate-pulse",
      queued: "bg-amber-950/50 text-amber-400 border-amber-800/60",
      failed: "bg-red-950/50 text-red-400 border-red-800/60",
    };
    return (
      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${colors[status] ?? "bg-zinc-800 text-zinc-300 border-zinc-700"}`}>
        {status}
      </span>
    );
  };

  const jobRows = mergedJobs.map((job) => [
    <span className="text-[10px] font-mono text-zinc-500">{job.id.slice(0, 8)}...</span>,
    <div className="flex flex-col">
      <span className="text-xs font-semibold text-white">{job.kind}</span>
      <span className="text-[9px] text-zinc-500">{job.system}</span>
    </div>,
    jobStatusBadge(job.status),
    <span className="text-[11px] text-zinc-400">{new Date(job.createdAt).toLocaleTimeString("tr-TR")}</span>,
    job.error ? (
      <div className="text-[10px] text-red-400 bg-red-950/20 border border-red-900/30 rounded p-1.5 max-w-xs overflow-hidden text-ellipsis whitespace-nowrap" title={job.error}>
        {job.error}
      </div>
    ) : (
      <span className="text-zinc-600 text-xs font-medium italic">Sorun yok</span>
    ),
  ]);

  return (
    <main className="min-h-screen bg-zinc-950 px-4 py-8 text-white md:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        
        {/* Başlık */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-900 pb-5">
          <div className="flex items-center gap-3">
            <div className="h-3 w-3 rounded-full bg-emerald-500 shadow-[0_0_12px_#10b981]" />
            <h1 className="text-3xl font-extrabold tracking-tight text-white">Kozmos Admin Paneli</h1>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-zinc-900/60 border border-zinc-800/80 p-2 pl-3 pr-4 shadow-md backdrop-blur-md">
            <div className="h-2 w-2 rounded-full bg-indigo-500" />
            <span className="text-xs font-semibold text-zinc-300">{authResult.email}</span>
          </div>
        </div>

        {/* Özet Kartlar */}
        <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard
            label="Kayıtlı Kullanıcılar"
            value={usersList.length}
            sub="toplam üye"
            color="indigo"
          />
          <StatCard
            label="Toplam Event (7g)"
            value={totalEvents.toLocaleString("tr-TR")}
            color="emerald"
          />
          <StatCard
            label="Cold-Start Havuzu"
            value={coldStartTotal.toLocaleString("tr-TR")}
            sub="toplam öğe"
            color="amber"
          />
          <StatCard
            label="Önbellek DNA Profili"
            value={dnaProfileCount.toLocaleString("tr-TR")}
            color="rose"
          />
        </section>

        {/* Kullanıcı Yönetimi - Library Stats */}
        <SectionCard title="Kullanıcı Kütüphane Yönetimi">
          <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
            Kayıtlı tüm kullanıcıların kütüphanelerindeki film ve dizi miktarları ile DNA çıkarma oranlarını görebilir, dilediğiniz kullanıcının DNA verilerini tamamen sıfırlayıp arka planda baştan analiz edilmesini sağlayabilirsiniz.
          </p>
          <Table
            headers={["Kullanıcı", "Hesap Geçmişi", "Kütüphane (DNA)", "DNA Kapsamı", "İşlemler"]}
            rows={userRows}
          />
        </SectionCard>

        {/* Veri Senkronu — Küratör listeleri + IMDb puanları (global) */}
        <SectionCard title="Veri Senkronu — Küratör Listeleri (MDBList) + IMDb Puanları">
          <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
            Küratör/tema listelerini MDBList&apos;ten çekip &quot;Listeler&quot; sekmesini doldurur. IMDb butonları
            kütüphanedeki film/dizilere gerçek IMDb puanlarını işler (arşiv &quot;IMDb&apos;ye göre&quot; sıralaması için).
            İşlem tamamlanana kadar sekmeyi kapatmayın.
          </p>
          <DataSyncButtons />
        </SectionCard>

        {/* Canlı İş Takip Logları */}
        <SectionCard title="Canlı Arka Plan İş Takibi (Son 10 İş)">
          <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
            Sistemde son zamanlarda en çok işlem gören arka plan veri eşitleme, TMDB senkronizasyonları, Inngest kuyruk aktiviteleri ve hata durumları.
          </p>
          <Table
            headers={["İş ID", "İş Türü & Sistem", "Durum", "Başlangıç", "Log / Hata Mesajı"]}
            rows={jobRows}
          />
        </SectionCard>

        {/* A/B Test Eventleri ve Dönüşüm */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <SectionCard title="Öneri Eventleri (Son 7 Gün)">
            <Table
              headers={["Variant", "Kaynak", "Aksiyon", "Sayı", "Kullanıcı"]}
              rows={eventRows}
            />
          </SectionCard>

          <SectionCard title="Variant Dönüşüm Oranı (Son 14 Gün)">
            <Table
              headers={["Variant", "Dönüşüm Oranı", "Gösterim"]}
              rows={convRows}
            />
          </SectionCard>
        </div>

        {/* DNA Cache & Sistem Araçları */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <SectionCard title="DNA Önbellek Yönetimi">
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              Global DNA analiz önbelleğini tamamen boşaltabilir, veya kendi film listenizin DNA profillerini sıfırlayabilirsiniz.
            </p>
            <FlushDnaCacheButton />
          </SectionCard>

          <SectionCard title="Yönetici Sayfaları & Tanılama">
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              Kozmos içerisindeki detaylı veri kalitesi, kişi analitikleri veya schema durumlarına yönlenin.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/admin/dna-quality"
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition-all hover:bg-zinc-850 hover:text-white"
              >
                DNA Kalitesi Raporu →
              </Link>
              <Link
                href="/admin/people"
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition-all hover:bg-zinc-850 hover:text-white"
              >
                Kişi Affinity Raporu →
              </Link>
            </div>
          </SectionCard>
        </div>
      </div>
    </main>
  );
}
