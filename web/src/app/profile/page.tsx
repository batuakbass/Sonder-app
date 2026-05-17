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
    <main className="min-h-screen bg-neutral-950 text-white">
      <div className="max-w-6xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold mb-6">Profilin</h1>
        <Suspense fallback={<div className="text-white/50">Yükleniyor…</div>}>
          <ProfileTabs initialTab={tab as "movies" | "series" | "music" | "cross-domain"} />
        </Suspense>
      </div>
    </main>
  );
}
