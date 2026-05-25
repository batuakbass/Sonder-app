import { notFound } from "next/navigation";
import {
  getPersonSignature,
  type PersonType,
  type PersonWork,
  type PersonInfluence,
} from "@/lib/recommender/personSignature";

interface PageProps {
  params: Promise<{ type: string; id: string }>;
}

function typeLabel(personType: PersonType): string {
  if (personType === "director") return "Yönetmen";
  if (personType === "artist") return "Sanatçı";
  return personType;
}

function Chip({ label }: { label: string }) {
  return (
    <span className="inline-block rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-200">
      {label}
    </span>
  );
}

export default async function PersonPage({ params }: PageProps) {
  const { type, id } = await params;

  if (type !== "director" && type !== "artist") {
    notFound();
  }

  const personType = type as PersonType;
  const record = await getPersonSignature(personType, id);

  if (!record) {
    notFound();
  }

  const { name, signature, works, influences, sourceCount } = record;
  const {
    pacing,
    mood,
    complexity,
    visuality,
    dominantThemes,
    dominantAtmosphere,
    dominantCinematography,
  } = signature;

  const numericFields: Array<{ label: string; value: number | undefined }> = [
    { label: "Tempo", value: pacing },
    { label: "Duygusal Pozitiflik", value: mood },
    { label: "Karmaşıklık", value: complexity },
    { label: "Görsellik", value: visuality },
  ];

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 text-zinc-100">
      {/* Başlık */}
      <h1 className="text-3xl font-bold">{name}</h1>
      <p className="mt-1 text-zinc-400">{typeLabel(personType)}</p>

      {/* İmza kartı */}
      <section className="mt-6 rounded-xl bg-zinc-900 p-4">
        <h2 className="mb-3 text-lg font-semibold">İmza</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {numericFields.map(({ label, value }) => (
            <div key={label} className="flex flex-col items-center rounded-lg bg-zinc-800 py-3">
              <span className="text-xs text-zinc-400">{label}</span>
              <span className="mt-1 text-xl font-bold">
                {value !== undefined ? `${value}` : "—"}
              </span>
              {value !== undefined && (
                <span className="text-xs text-zinc-500">/ 10</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Dominant Temalar */}
      {dominantThemes.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Dominant Temalar</h2>
          <div className="flex flex-wrap gap-2">
            {dominantThemes.map((t) => (
              <Chip key={t} label={t} />
            ))}
          </div>
        </section>
      )}

      {/* Atmosfer */}
      {dominantAtmosphere.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Atmosfer</h2>
          <div className="flex flex-wrap gap-2">
            {dominantAtmosphere.map((t) => (
              <Chip key={t} label={t} />
            ))}
          </div>
        </section>
      )}

      {/* Sinematografi */}
      {dominantCinematography.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Sinematografi</h2>
          <div className="flex flex-wrap gap-2">
            {dominantCinematography.map((t) => (
              <Chip key={t} label={t} />
            ))}
          </div>
        </section>
      )}

      {/* Eserler */}
      {works.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Eserler</h2>
          <ul className="space-y-1">
            {works.map((w: PersonWork) => (
              <li key={w.id} className="flex items-center justify-between rounded-lg bg-zinc-900 px-3 py-2 text-sm">
                <span>{w.title}</span>
                <span className="ml-4 text-zinc-400">{w.weight}/10</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Etkilendikleri / Birlikte Çalıştıkları */}
      <section className="mt-6">
        <h2 className="mb-2 text-lg font-semibold">Etkilendikleri / Birlikte Çalıştıkları</h2>
        {influences && influences.length > 0 ? (
          <ul className="space-y-1">
            {influences.map((inf: PersonInfluence) => (
              <li key={inf.extId} className="flex items-center justify-between rounded-lg bg-zinc-900 px-3 py-2 text-sm">
                <span className="text-zinc-300">{inf.extId}</span>
                <span className="ml-4 text-zinc-400 capitalize">{inf.type.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-zinc-500">Bilgi yok</p>
        )}
      </section>

      {/* Footer */}
      <footer className="mt-8 border-t border-zinc-800 pt-4 text-sm text-zinc-500">
        Kaynak eser sayısı: {sourceCount}
      </footer>
    </main>
  );
}
