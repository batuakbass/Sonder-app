import { Suspense } from "react";
import ProfileTabs from "@/components/profile/ProfileTabs";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  const tab = params.tab ?? "movies";

  return (
    <main
      className="min-h-screen"
      style={{ backgroundColor: "var(--bg)", color: "var(--text-primary)" }}
    >
      <div className="max-w-6xl mx-auto px-4 py-8">
        <h1
          className="text-2xl font-bold mb-6"
          style={{ color: "var(--text-primary)" }}
        >
          Profilin
        </h1>
        <Suspense
          fallback={
            <div style={{ color: "var(--text-tertiary)" }}>Yükleniyor…</div>
          }
        >
          <ProfileTabs initialTab={tab as "movies" | "series" | "music" | "cross-domain"} />
        </Suspense>
      </div>
    </main>
  );
}
