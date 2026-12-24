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
import FavoritesCard from "./FavoritesCard";
import ShapingFilmsCard, { type ShapingFilmEntry } from "./ShapingFilmsCard";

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
  shapingFilms?: ShapingFilmEntry[];
  tasteStatement: string | null;
}

export default function ProfileTabs({ initialTab }: { initialTab: Scope }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [tab, setTab] = useState<Scope>(initialTab);
  const [data, setData] = useState<ProfileData | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [recomputeMsg, setRecomputeMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/profile/aggregate?scope=${tab}`, { method: "POST" })
      .then((r) => {
        if (!cancelled) setNeedsLogin(r.status === 401);
        return r.ok ? r.json() : null;
      })
      .then(async (d: ProfileData | null) => {
        if (cancelled) return;
        setData(d);
        // Auto-recompute trigger (SENKRON):
        //   - Top affinity < 110 (eski formülün ürünü) VEYA listeler boşsa
        //   - Oturum başına 1 kez (sessionStorage flag)
        //   - Sync endpoint'i kullanıyor → request bitince fresh data geliyor
        if (d && (tab === "movies" || tab === "series")) {
          const maxAffinity = Math.max(
            ...(d.topDirectors ?? []).map((x) => x.affinityScore),
            ...(d.topActors ?? []).map((x) => x.affinityScore),
            0,
          );
          const isEmpty =
            (d.topDirectors?.length ?? 0) === 0 && (d.topActors?.length ?? 0) === 0;
          const isStale = maxAffinity > 0 && maxAffinity < 110;
          // 2026-05-26 v2: limit 100→500, DNA filtresi düşürüldü; yeni flag
          const flagKey = `autoRecompute:v2:${tab}`;
          if ((isEmpty || isStale) && typeof window !== "undefined" && !sessionStorage.getItem(flagKey)) {
            sessionStorage.setItem(flagKey, "1");
            setRecomputeMsg("Yeni puanlama formülü uygulanıyor…");
            try {
              const syncRes = await fetch("/api/people/recompute-sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ scope: tab }),
              });
              if (syncRes.ok && !cancelled) {
                const aggRes = await fetch(
                  `/api/profile/aggregate?scope=${tab}&forceRefresh=true`,
                  { method: "POST" },
                );
                if (aggRes.ok && !cancelled) {
                  const fresh = (await aggRes.json()) as ProfileData;
                  setData(fresh);
                  setRecomputeMsg("Sıralama güncellendi.");
                  setTimeout(() => !cancelled && setRecomputeMsg(null), 4000);
                }
              }
            } catch {
              if (!cancelled) setRecomputeMsg(null);
            }
          }
        }
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  function changeTab(next: Scope) {
    setTab(next);
    const params = new URLSearchParams(sp?.toString() ?? "");
    params.set("tab", next);
    router.replace(`/profile?${params.toString()}`);
  }

  /**
   * Yönetmen + Oyuncu affinity tablosunu (user_person_affinity) SENKRON
   * olarak yeniden hesaplar. Eskiden Inngest kuyruğuna atıyordu ama job
   * bitmeden cache tazeleniyordu → eski data dönüyordu. Yeni sync endpoint
   * tek HTTP request içinde tamamlıyor.
   *
   * Music ve cross-domain hâlâ Inngest path'i — onlar için Spotify token
   * gerekiyor ve cross-domain merge ediyor.
   */
  async function recompute() {
    if (recomputing) return;
    setRecomputing(true);
    setRecomputeMsg("Affinity skorları yeniden hesaplanıyor…");

    try {
      if (tab === "movies" || tab === "series") {
        // Senkron path — director + actor aynı request içinde
        const res = await fetch("/api/people/recompute-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: tab }),
        });
        if (!res.ok) throw new Error("sync recompute failed");
      } else {
        // cross-domain & music için legacy Inngest path
        const targetScopes: Array<"movies" | "series" | "music"> =
          tab === "cross-domain" ? ["movies", "series"] : ["music"];
        const jobs: Array<{ personType: "director" | "actor" | "artist"; scope: "movies" | "series" | "music" }> = [];
        for (const s of targetScopes) {
          if (s === "music") jobs.push({ personType: "artist", scope: "music" });
          else {
            jobs.push({ personType: "director", scope: s });
            jobs.push({ personType: "actor", scope: s });
          }
        }
        await Promise.all(
          jobs.map((j) =>
            fetch("/api/people/recompute", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(j),
            }),
          ),
        );
        // Cross-domain & music için Inngest async — kullanıcıya ipucu ver
        setRecomputeMsg("Music/cross-domain işi kuyruğa atıldı. Sayfayı birkaç sn sonra yenile.");
      }

      // Aggregate cache'i bypass et — fresh data al
      const aggRes = await fetch(`/api/profile/aggregate?scope=${tab}&forceRefresh=true`, {
        method: "POST",
      });
      if (aggRes.ok) {
        const d = (await aggRes.json()) as ProfileData;
        setData(d);
      }
      if (tab === "movies" || tab === "series") {
        setRecomputeMsg("Hesaplama tamamlandı. Yeni puanlama sırasıyla görüyorsun.");
      }
    } catch {
      setRecomputeMsg("Hesaplama başlatılamadı — bir sorun oldu, tekrar dene.");
    } finally {
      setRecomputing(false);
      setTimeout(() => setRecomputeMsg(null), 6000);
    }
  }

  return (
    <div>
      {/* Tab bar */}
      <div
        className="flex gap-1 mb-6 overflow-x-auto"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        {TABS.map((t) => {
          const isActive = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => changeTab(t.id)}
              className="px-4 py-2 text-sm transition whitespace-nowrap relative"
              style={{
                color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                borderBottom: isActive ? "2px solid var(--text-primary)" : "2px solid transparent",
                marginBottom: "-1px",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div style={{ color: "var(--text-secondary)" }}>Yükleniyor…</div>
      ) : data ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex flex-col gap-0.5">
              {data.cached && data.cachedAt && (
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Önbellekten — {new Date(data.cachedAt).toLocaleString("tr-TR")}
                </p>
              )}
              {recomputeMsg && (
                <p className="text-xs" style={{ color: "var(--text-primary)" }}>
                  {recomputeMsg}
                </p>
              )}
            </div>
            <button
              onClick={recompute}
              disabled={recomputing}
              className="text-xs px-3 py-1.5 rounded-full transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-surface-raised"
              style={{
                border: "1px solid var(--border)",
                color: "var(--text-primary)",
              }}
              title="Yönetmen/oyuncu affinity skorlarını rating-ağırlıklı formülle yeniden hesaplar"
            >
              {recomputing ? "Hesaplanıyor…" : "↻ Yeniden Hesapla"}
            </button>
          </div>
          {data.partial && (
            <p className="text-xs" style={{ color: "var(--accent-orange)" }}>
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
          {(tab === "movies" || tab === "series") && (
            <FavoritesCard scope={tab as "movies" | "series"} />
          )}
          {(tab === "movies" || tab === "series") && (
            <ShapingFilmsCard films={data.shapingFilms} scope={tab} />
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
            <p
              className="text-[10px] leading-relaxed rounded-xl px-3 py-2"
              style={{
                color: "var(--text-secondary)",
                backgroundColor: "rgba(0,192,48,0.06)",
                border: "1px solid rgba(0,192,48,0.20)",
              }}
            >
              <span className="font-medium" style={{ color: "var(--accent-green)" }}>
                Yeşil rozetli
              </span>{" "}
              kişiler hem film hem dizi izlemelerinde geçiyor — onlar senin cross-domain favori isimlerin. Yandaki rakam toplam eser sayısıdır.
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
              <h3
                className="font-sans text-[10px] tracking-[0.15em] uppercase"
                style={{ color: "var(--text-tertiary)" }}
              >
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
        <div style={{ color: "var(--text-secondary)" }}>
          {needsLogin ? "Zevk profilini görmek için giriş yapmalısın." : "Profil verisi yüklenemedi."}
        </div>
      )}
    </div>
  );
}
