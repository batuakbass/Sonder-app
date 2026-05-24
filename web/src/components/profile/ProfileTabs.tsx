"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ProfileDnaCard from "./ProfileDnaCard";
import TopPersonsList from "./TopPersonsList";
import LetterboxdImpactCard from "./LetterboxdImpactCard";
import CrossDomainBridge from "./CrossDomainBridge";
import TasteStatement from "./TasteStatement";
import TagCloud from "@/components/TagCloud";
import StreamingPreferencesCard from "./StreamingPreferencesCard";
import PersonalityCard from "./PersonalityCard";
import LovedKeywordsCard from "./LovedKeywordsCard";

type Scope = "movies" | "series" | "music" | "cross-domain";

const TABS: { id: Scope; label: string }[] = [
  { id: "movies", label: "Filmler" },
  { id: "series", label: "Diziler" },
  { id: "music", label: "Müzik" },
  { id: "cross-domain", label: "Cross-Domain" },
];

interface ProfileData {
  cached: boolean;
  cachedAt?: string;
  partial: boolean;
  failures?: string[];
  aggregateDna: unknown;
  radarAxes: Record<string, number> | null;
  topDirectors: Array<{
    extId: string;
    name: string;
    avatar?: string | null;
    affinityScore: number;
    workCount: number;
    overlap?: "movies" | "series" | "both";
  }>;
  topActors: Array<{
    extId: string;
    name: string;
    avatar?: string | null;
    affinityScore: number;
    workCount: number;
    overlap?: "movies" | "series" | "both";
  }>;
  letterboxdStats: { totalRatings: number; avgRating: number; topGenres: string[]; decadeDistribution: Record<string, number> } | null;
  crossDomainBridges: Array<{ sourceScope: string; targetScope: string; similarity: number; exampleItems?: unknown[] }> | null;
  dominantTags: { atmosphere: string[]; themes: string[]; cinematography: string[] } | null;
  tasteStatement: string | null;
}

export default function ProfileTabs({ initialTab }: { initialTab: Scope }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [tab, setTab] = useState<Scope>(initialTab);
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [recomputeMsg, setRecomputeMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/profile/aggregate?scope=${tab}`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ProfileData | null) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [tab]);

  function changeTab(next: Scope) {
    setTab(next);
    const params = new URLSearchParams(sp?.toString() ?? "");
    params.set("tab", next);
    router.replace(`/profile?${params.toString()}`);
  }

  /**
   * Yönetmen + Oyuncu affinity tablosunu (user_person_affinity) Inngest üzerinden
   * yeniden hesaplar. Affinity formülü güncellendiğinde (ör. rating-weighted scale)
   * DB'deki eski skorlar yenilenmek zorunda — bu düğme onu tetikler.
   *
   * Cross-domain tab'inde her iki scope (movies+series) için de kuyruğa atar.
   * Music tab'inde artist için.
   */
  async function recompute() {
    if (recomputing) return;
    setRecomputing(true);
    setRecomputeMsg("Hesaplama kuyruğa alındı…");

    const targetScopes: Array<"movies" | "series" | "music"> =
      tab === "cross-domain"
        ? ["movies", "series"]
        : tab === "music"
          ? ["music"]
          : [tab];

    const jobs: Array<{ personType: "director" | "actor" | "artist"; scope: "movies" | "series" | "music" }> = [];
    for (const s of targetScopes) {
      if (s === "music") {
        jobs.push({ personType: "artist", scope: "music" });
      } else {
        jobs.push({ personType: "director", scope: s });
        jobs.push({ personType: "actor", scope: s });
      }
    }

    try {
      await Promise.all(
        jobs.map((j) =>
          fetch("/api/people/recompute", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(j),
          }),
        ),
      );

      // Aggregate cache'i de zorla yenile — yeni affinity skorları profile'a yansısın
      const aggRes = await fetch(`/api/profile/aggregate?scope=${tab}&forceRefresh=true`, {
        method: "POST",
      });
      if (aggRes.ok) {
        const d = (await aggRes.json()) as ProfileData;
        setData(d);
      }
      setRecomputeMsg("Hesaplama tamamlandı. Yönetmen/oyuncu sıralaması güncellendi.");
    } catch {
      setRecomputeMsg("Hesaplama başlatılamadı — bir sorun oldu, tekrar dene.");
    } finally {
      setRecomputing(false);
      setTimeout(() => setRecomputeMsg(null), 5000);
    }
  }

  return (
    <div>
      {/* Tab bar */}
      <div className="flex gap-1 mb-6 border-b border-[#E5E7EB] overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => changeTab(t.id)}
            className={`px-4 py-2 text-sm transition whitespace-nowrap ${
              tab === t.id
                ? "text-[#111827] border-b-2 border-[#111827]"
                : "text-[#6B7280] hover:text-[#111827]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-[#6B7280]">Yükleniyor…</div>
      ) : data ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex flex-col gap-0.5">
              {data.cached && data.cachedAt && (
                <p className="text-xs text-[#9CA3AF]">
                  Önbellekten — {new Date(data.cachedAt).toLocaleString("tr-TR")}
                </p>
              )}
              {recomputeMsg && (
                <p className="text-xs text-[#111827]">{recomputeMsg}</p>
              )}
            </div>
            <button
              onClick={recompute}
              disabled={recomputing}
              className="text-xs px-3 py-1.5 rounded-full border border-[#E5E7EB] text-[#111827] hover:bg-[#F8F9FA] disabled:opacity-50 disabled:cursor-not-allowed transition"
              title="Yönetmen/oyuncu affinity skorlarını rating-ağırlıklı formülle yeniden hesaplar"
            >
              {recomputing ? "Hesaplanıyor…" : "↻ Yeniden Hesapla"}
            </button>
          </div>
          {data.partial && (
            <p className="text-xs text-[#92400E]">
              Bazı bilgiler şu an mevcut değil — tekrar deneyin.
            </p>
          )}
          <ProfileDnaCard
            radarAxes={data.radarAxes}
            dominantTags={data.dominantTags ?? undefined}
          />
          <TasteStatement statement={data.tasteStatement} />
          {(tab === "movies" || tab === "series") && (
            <PersonalityCard scope={tab as "movies" | "series"} />
          )}
          <div className="grid md:grid-cols-2 gap-6">
            <TopPersonsList
              title={
                tab === "series"
                  ? "Top Yaratıcılar (Diziler)"
                  : tab === "cross-domain"
                    ? "Top Yönetmen & Yaratıcılar"
                    : "Top Yönetmenler (Filmler)"
              }
              persons={data.topDirectors ?? []}
              type="director"
              scope={tab}
            />
            <TopPersonsList
              title={
                tab === "series"
                  ? "Top Oyuncular (Diziler)"
                  : tab === "cross-domain"
                    ? "Top Oyuncular (Film + Dizi)"
                    : "Top Oyuncular (Filmler)"
              }
              persons={data.topActors ?? []}
              type="actor"
              scope={tab}
            />
          </div>
          {/* Cross-domain tab → örtüşme açıklayıcısı */}
          {tab === "cross-domain" && (
            <p className="text-[10px] text-[#6B7280] leading-relaxed bg-emerald-50/50 border border-emerald-200/60 rounded-xl px-3 py-2">
              <span className="font-medium text-emerald-700">Yeşil rozetli</span> kişiler hem film hem dizi izlemelerinde geçiyor — onlar
              senin cross-domain favori isimlerin. Yandaki rakam toplam eser sayısıdır.
            </p>
          )}
          {(tab === "movies" || tab === "series") && (
            <LovedKeywordsCard scope={tab as "movies" | "series"} />
          )}
          {tab === "movies" && (
            <LetterboxdImpactCard stats={data.letterboxdStats} />
          )}
          {tab === "cross-domain" && (
            <CrossDomainBridge bridges={data.crossDomainBridges ?? []} />
          )}
          {data.dominantTags && (
            <div className="space-y-4">
              <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF]">
                Dominant Tag'ler
              </h3>
              <TagCloud type="atmosphere" tags={data.dominantTags.atmosphere ?? []} />
              <TagCloud type="themes" tags={data.dominantTags.themes ?? []} />
              <TagCloud
                type="cinematography"
                tags={data.dominantTags.cinematography ?? []}
              />
            </div>
          )}
          <StreamingPreferencesCard />
        </div>
      ) : (
        <div className="text-[#6B7280]">Profil verisi yüklenemedi.</div>
      )}
    </div>
  );
}
