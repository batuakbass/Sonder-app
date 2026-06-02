"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/store/useStore";
import { useAuthStore } from "@/store/useAuthStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import type { Language } from "@/store/locales";
import { ThemeSwitcher } from "@/components/ui/theme-switcher";
import SearchOmnibox from "@/components/SearchOmnibox";

type CuratorTab = "movies" | "series" | "books" | "music";

const CURATOR_TABS: { key: CuratorTab; label: string }[] = [
  { key: "movies", label: "Filmler" },
  { key: "series", label: "Diziler" },
  { key: "music", label: "Müzik" },
  { key: "books", label: "Kitaplar" },
];

const LANG_OPTIONS: { code: Language; label: string }[] = [
  { code: "tr", label: "Türkçe" },
  { code: "en", label: "English" },
  { code: "de", label: "Deutsch" },
];

export default function TopNavBar() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();

  const { activeCuratorTab, setActiveCuratorTab, language, setLanguage } = useStore();

  const user = useAuthStore((s) => s.user);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const signOut = useAuthStore((s) => s.signOut);
  const { spotifyConnected, connect, disconnect, checking } = useSpotifySession();

  const [accountOpen, setAccountOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const langRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const isOnProfile = pathname.startsWith("/profile");
  const isOnCurator = !isOnProfile;

  const goToCurator = useCallback(
    (tab: CuratorTab) => {
      setActiveCuratorTab(tab);
      if (pathname !== "/") {
        router.push("/");
      }
    },
    [pathname, router, setActiveCuratorTab],
  );

  const userMeta = user?.user_metadata ?? {};
  const displayName: string =
    (userMeta.full_name as string) ||
    (userMeta.name as string) ||
    (user?.email as string) ||
    "Misafir";
  const avatarUrl: string =
    (userMeta.avatar_url as string) ||
    `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(
      user?.id ?? "sondera",
    )}&backgroundColor=F8F9FA`;

  // Profile tab querysi
  const profileTab = searchParams?.get("tab") ?? "movies";

  return (
    <header
      className="sticky top-0 z-40 w-full backdrop-blur-2xl"
      style={{
        backgroundColor: "var(--header-bg)",
        borderBottom: "1px solid var(--header-border)",
      }}
    >
      <div className="app-container flex h-14 items-center gap-6">
        {/* ── Marka ─────────────────────────────────────────── */}
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5"
          aria-label="Sondera ana sayfa"
        >
          <span
            className="flex h-7 w-7 items-center justify-center rounded-lg"
            style={{ backgroundColor: "var(--pill-active)" }}
          >
            <span className="material-symbols-outlined icon-filled text-[14px] text-text-inverse">
              all_inclusive
            </span>
          </span>
          <span className="hidden sm:flex flex-col leading-none">
            <span
              className="font-sans text-[14px] font-bold tracking-[0.18em]"
              style={{ color: "var(--text-primary)" }}
            >
              SONDERA
            </span>
            <span
              className="mt-0.5 font-sans text-[8px] tracking-[0.32em] uppercase"
              style={{ color: "var(--text-tertiary)" }}
            >
              LifeOS
            </span>
          </span>
        </Link>

        {/* ── Ana Nav (Küratör tab'leri) ────────────────────── */}
        <nav
          className="ml-2 hidden md:flex items-center gap-1"
          aria-label="Ana modüller"
        >
          {CURATOR_TABS.map((tab) => {
            const isActive = isOnCurator && activeCuratorTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => goToCurator(tab.key)}
                className="relative px-3.5 py-2 font-sans text-[12px] font-semibold tracking-[0.06em] uppercase transition-colors"
                style={{
                  color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                }}
                onMouseEnter={(e) => {
                  if (!isActive) e.currentTarget.style.color = "var(--text-primary)";
                }}
                onMouseLeave={(e) => {
                  if (!isActive) e.currentTarget.style.color = "var(--text-secondary)";
                }}
              >
                {tab.label}
                {isActive && (
                  <span
                    className="absolute left-3.5 right-3.5 -bottom-[1px] h-[2px] rounded-full"
                    style={{ backgroundColor: "var(--text-primary)" }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* ── Arama (PC) ────────────────────────────────────── */}
        <div className="ml-auto hidden md:flex">
          <SearchOmnibox variant="desktop" />
        </div>

        {/* ── Sağ Aksesuarlar ────────────────────────────────── */}
        <div className="ml-auto flex items-center gap-2 md:ml-2">
          {/* Profile link */}
          <Link
            href={`/profile?tab=${profileTab}`}
            className="hidden md:inline-flex px-3 py-1.5 rounded-lg font-sans text-[11px] font-semibold tracking-[0.08em] uppercase transition-colors"
            style={{
              color: isOnProfile ? "var(--text-primary)" : "var(--text-secondary)",
              backgroundColor: isOnProfile ? "var(--surface-raised)" : "transparent",
            }}
          >
            Profil
          </Link>

          {/* Spotify bağlantı (sadece desktop, durum göstergesi) */}
          {!checking && (
            <button
              onClick={spotifyConnected ? disconnect : connect}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-sans text-[10px] font-medium tracking-[0.10em] uppercase transition-colors"
              style={{
                color: spotifyConnected ? "#1DB954" : "var(--text-secondary)",
                backgroundColor: spotifyConnected ? "rgba(29,185,84,0.10)" : "transparent",
              }}
              title={spotifyConnected ? "Spotify bağlı — ayırmak için tıkla" : "Spotify bağla"}
            >
              <span className="material-symbols-outlined text-[14px]">
                {spotifyConnected ? "check_circle" : "library_music"}
              </span>
              <span className="hidden xl:inline">Spotify</span>
            </button>
          )}

          {/* Takvim — yaklaşan içerikler */}
          <Link
            href="/takvim"
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-surface-raised"
            style={{ color: pathname.startsWith("/takvim") ? "var(--text-primary)" : "var(--text-secondary)" }}
            aria-label="Takvim"
            title="Yaklaşan içerikler / Takvim"
          >
            <span className="material-symbols-outlined text-[20px]">calendar_month</span>
          </Link>

          {/* Tema */}
          <div className="hidden md:flex shrink-0">
            <ThemeSwitcher />
          </div>

          {/* Dil */}
          <div className="relative" ref={langRef}>
            <button
              onClick={() => setLangOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-surface-raised"
              style={{ color: "var(--text-secondary)" }}
              aria-label="Dil seç"
            >
              <span className="material-symbols-outlined text-[20px]">translate</span>
            </button>
            {langOpen && (
              <div
                className="absolute right-0 top-11 z-50 min-w-[160px] overflow-hidden rounded-xl py-1.5"
                style={{
                  backgroundColor: "var(--surface)",
                  boxShadow: "var(--shadow-modal)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                {LANG_OPTIONS.map((opt) => {
                  const isActive = language === opt.code;
                  return (
                    <button
                      key={opt.code}
                      onClick={() => {
                        setLanguage(opt.code);
                        setLangOpen(false);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-raised"
                      style={{
                        color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                      }}
                    >
                      <span className="font-sans text-[12px]">{opt.label}</span>
                      {isActive && (
                        <span
                          className="material-symbols-outlined icon-filled ml-auto text-[16px]"
                          style={{ color: "var(--text-primary)" }}
                        >
                          check_circle
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Hesap / Avatar */}
          <div className="relative" ref={accountRef}>
            <button
              onClick={() => {
                if (!user) signInWithGoogle();
                else setAccountOpen((v) => !v);
              }}
              className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full shrink-0"
              style={{ border: "1.5px solid var(--border)" }}
              aria-label={user ? "Hesap menüsü" : "Google ile giriş"}
            >
              <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
            </button>
            {accountOpen && user && (
              <div
                className="absolute right-0 top-11 z-50 min-w-[220px] overflow-hidden rounded-xl py-1.5"
                style={{
                  backgroundColor: "var(--surface)",
                  boxShadow: "var(--shadow-modal)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div
                  className="px-4 py-2.5"
                  style={{ borderBottom: "1px solid var(--border-subtle)" }}
                >
                  <p
                    className="font-sans text-[12px] font-semibold truncate"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {displayName}
                  </p>
                  {user.email && (
                    <p
                      className="mt-0.5 font-sans text-[10px] truncate"
                      style={{ color: "var(--text-tertiary)" }}
                    >
                      {user.email}
                    </p>
                  )}
                </div>
                <Link
                  href={`/profile?tab=${profileTab}`}
                  onClick={() => setAccountOpen(false)}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-surface-raised"
                >
                  <span
                    className="material-symbols-outlined text-[16px]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    person
                  </span>
                  <span
                    className="font-sans text-[12px]"
                    style={{ color: "var(--text-primary)" }}
                  >
                    Profilim
                  </span>
                </Link>
                <button
                  onClick={async () => {
                    setAccountOpen(false);
                    await signOut();
                  }}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-surface-raised"
                >
                  <span
                    className="material-symbols-outlined text-[16px]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    logout
                  </span>
                  <span
                    className="font-sans text-[12px]"
                    style={{ color: "var(--text-primary)" }}
                  >
                    Çıkış
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
