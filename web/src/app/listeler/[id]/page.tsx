/**
 * /listeler/[id] — Tek küratör listesinin tüm içeriği.
 * Server component; curated_lists + curated_list_items'tan okur, poster grid'i çizer.
 */

import { notFound } from "next/navigation";
import Link from "next/link";
import BackButton from "@/components/BackButton";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

interface ItemRow {
  tmdb_id: number;
  title: string | null;
  poster_url: string | null;
  year: string | null;
  position: number;
}

export default async function CuratedListPage({ params }: PageProps) {
  const { id } = await params;
  const sb = getSupabaseAdmin();
  if (!sb) notFound();

  const { data: list } = await sb
    .from("curated_lists")
    .select("id, title, scope, curator, description, likes, item_count")
    .eq("id", id)
    .maybeSingle();
  if (!list) notFound();

  const scope = list.scope === "series" ? "series" : "movies";

  const { data: itemsRaw } = await sb
    .from("curated_list_items")
    .select("tmdb_id, title, poster_url, year, position")
    .eq("list_id", id)
    .order("position", { ascending: true });
  const items = (itemsRaw ?? []) as ItemRow[];

  return (
    <div className="min-h-screen bg-bg text-text-primary">
      <div className="max-w-5xl mx-auto px-4 py-8">
        <BackButton fallback="/" />

        <header className="mt-4 mb-6">
          <p className="text-[10px] tracking-[0.15em] uppercase text-text-tertiary">Küratör Listesi</p>
          <h1 className="font-semibold text-2xl md:text-3xl leading-tight text-text-primary mt-1">{list.title}</h1>
          <p className="text-xs text-text-tertiary mt-1.5">
            {(list.item_count as number) ?? items.length} yapım
            {list.curator ? ` · @${list.curator}` : ""}
            {(list.likes as number) > 0 ? ` · ♥ ${list.likes}` : ""}
          </p>
          {list.description && (
            <p className="text-sm text-text-secondary leading-relaxed mt-3 max-w-2xl">{list.description}</p>
          )}
        </header>

        {items.length === 0 ? (
          <p className="text-text-tertiary text-sm py-10">Bu listede henüz içerik yok.</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
            {items.map((it) => (
              <Link key={it.tmdb_id} href={`/${scope}/${it.tmdb_id}`} className="group flex flex-col gap-1.5">
                <div
                  className="relative aspect-[2/3] rounded-xl overflow-hidden bg-surface-raised transition-transform duration-300 group-hover:scale-[1.03]"
                  style={{ boxShadow: "0 4px 14px -4px oklch(0% 0 0 / 0.15)" }}
                >
                  {it.poster_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.poster_url} alt={it.title ?? ""} className="w-full h-full object-cover" loading="lazy" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary text-[10px]">
                      {it.title}
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-text-primary font-medium leading-tight line-clamp-2 group-hover:text-accent-blue transition-colors">
                  {it.title}
                </p>
                {it.year && <p className="text-[10px] text-text-tertiary">{it.year}</p>}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
