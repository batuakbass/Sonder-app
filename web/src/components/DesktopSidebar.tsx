"use client";

import { useStore } from "@/store/useStore";
import type { Language } from "@/store/locales";
import { m } from "framer-motion";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import { useAuthStore } from "@/store/useAuthStore";
import { usePathname, useRouter } from "next/navigation";
import { ThemeSwitcher } from "@/components/ui/theme-switcher";

type Module = "ledger" | "focus" | "vault" | "curator";

// ... existing definitions ...
const modules: { key: Module; icon: string; label: string }[] = [
  { key: "ledger",  icon: "account_balance_wallet", label: "Finans"  },
  { key: "focus",   icon: "timer",                  label: "Odak"    },
  { key: "vault",   icon: "inventory_2",             label: "Kasa"    },
  { key: "curator", icon: "auto_awesome",            label: "Küratör" },
];

const langOptions: { code: Language; name: string }[] = [
  { code: "tr", name: "TR" },
  { code: "en", name: "EN" },
  { code: "de", name: "DE" },
];

const fabConfig: Record<Module, { icon: string; label: string } | null> = {
  ledger:  { icon: "add_circle", label: "Yeni Kayıt" },
  vault:   { icon: "note_add",   label: "Yeni Not"   },
  focus:   null,
  curator: null,
};

function SidebarItem({ 
  mod, 
  isActive, 
  onClick, 
}: { 
  mod: { key: string; icon: string; label: string }; 
  isActive: boolean; 
  onClick: () => void; 
}) {
  return (
    <m.button
      whileHover={{ scale: 1.06, x: 4 }}
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 400, damping: 20 }}
      onClick={onClick}
      style={{ transformOrigin: "left center" }}
      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-left transition-colors duration-200 ${
        isActive ? "bg-pill-active text-text-inverse shadow-md shadow-pill-active/20" : "text-text-secondary hover:bg-surface-raised hover:text-text-primary"
      }`}
    >
      <span
        className={`material-symbols-outlined text-[18px] transition-colors duration-200 ${isActive ? "icon-filled text-text-inverse" : ""}`}
      >
        {mod.icon}
      </span>
      <span className="font-sans text-[13px] font-medium tracking-wide">{mod.label}</span>
    </m.button>
  );
}

export default function DesktopSidebar() {
  const {
    activeModule, setActiveModule,
    language, setLanguage,
    setIsEntryModalOpen, setIsNoteModalOpen,
  } = useStore();

  const { spotifyConnected, connect, disconnect, checking } = useSpotifySession();
  const user = useAuthStore((s) => s.user);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const signOut = useAuthStore((s) => s.signOut);

  const pathname = usePathname();
  const router = useRouter();
  const isOnProfile = pathname?.startsWith("/profile") ?? false;

  const handleModuleClick = (key: Module) => {
    setActiveModule(key);
    // /profile gibi sub-route'tan modül tıklayınca ana shell'e dön
    if (pathname && pathname !== "/") {
      router.push("/");
    }
  };

  const userMeta = user?.user_metadata ?? {};
  const displayName: string =
    (userMeta.full_name as string) ||
    (userMeta.name as string) ||
    (user?.email as string) ||
    "Batuhan";
  const avatarUrl: string =
    (userMeta.avatar_url as string) ||
    `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(
      user?.id ?? "kozmos"
    )}&backgroundColor=F8F9FA`;

  const fab = fabConfig[activeModule];

  const handleFAB = () => {
    if (activeModule === "ledger") setIsEntryModalOpen(true);
    if (activeModule === "vault")  setIsNoteModalOpen(true);
  };

  return (
    /* Yüzen panel — ekran kenarlarından 16px içeride, tam yükseklik eksi 32px */
    <aside
      className="hidden md:flex flex-col fixed left-4 top-4 z-50 select-none overflow-hidden"
      style={{
        width: "220px",
        height: "calc(100vh - 32px)",
        backgroundColor: "var(--sidebar-bg)",
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        border: "1px solid var(--sidebar-border)",
        borderRadius: "28px",
        boxShadow: "var(--shadow-sidebar)",
      }}
    >
      {/* ── Marka ─────────────────────────────────────────── */}
      <div className="px-5 pt-6 pb-5">
        <div className="flex items-center gap-3">
          {/* Logo kutusu — koyu pill içinde beyaz ikon */}
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: "var(--pill-active)" }}
          >
            <span className="material-symbols-outlined icon-filled text-[15px] text-text-inverse">
              all_inclusive
            </span>
          </div>
          <div>
            <p
              className="font-sans text-[15px] font-bold leading-none tracking-[0.15em]"
              style={{ color: "var(--text-primary)" }}
            >
              SONDERA
            </p>
            <p
              className="font-sans text-[9px] tracking-[0.28em] uppercase mt-0.5"
              style={{ color: "var(--text-tertiary)" }}
            >
              LifeOS
            </p>
          </div>
        </div>
      </div>

      {/* ── Navigasyon ────────────────────────────────────── */}
      <nav 
        className="flex-1 px-3 py-2 flex flex-col gap-1"
      >
        <p
          className="font-sans text-[9px] tracking-[0.20em] uppercase px-3 mb-2"
          style={{ color: "var(--text-tertiary)" }}
        >
          Modüller
        </p>

        {modules.map((mod) => (
          <SidebarItem
            key={mod.key}
            mod={mod}
            isActive={!isOnProfile && activeModule === mod.key}
            onClick={() => handleModuleClick(mod.key)}
          />
        ))}

        {/* Profil — modüllerle aynı seviyede, kendi aktif state'i ile */}
        <SidebarItem
          mod={{ key: "profile", icon: "person", label: "Profil" }}
          isActive={isOnProfile}
          onClick={() => router.push("/profile?tab=movies")}
        />
      </nav>

      {/* ── Birincil Eylem (FAB) ──────────────────────────── */}
      {fab && (
        <div className="px-3 pb-3">
          <button
            onClick={handleFAB}
            className="w-full flex items-center gap-2.5 justify-center py-3 rounded-xl transition-all duration-200 font-sans text-[11px] tracking-[0.10em] uppercase font-medium text-text-inverse bg-pill-active hover:opacity-90 shadow-sm"
          >
            <span className="material-symbols-outlined text-[15px] icon-filled">
              {fab.icon}
            </span>
            {fab.label}
          </button>
        </div>
      )}

      {/* ── Alt: Dil + Kullanıcı ─────────────────────────── */}
      <div
        className="px-3 pb-5 pt-4 flex flex-col gap-4"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        {/* Hesap & Bağlantılar */}
        {!user && (
          <button
            onClick={signInWithGoogle}
            className="flex items-center justify-center gap-2 py-2 rounded-lg font-sans text-[10px] tracking-widest uppercase transition-all duration-200 bg-white text-text-primary border border-border hover:bg-surface-raised"
          >
            <span className="material-symbols-outlined text-[14px]">login</span>
            Google ile Giriş
          </button>
        )}

        {!checking && (
          <button
            onClick={spotifyConnected ? disconnect : connect}
            className={`flex items-center justify-center gap-2 py-2 rounded-lg font-sans text-[10px] tracking-widest uppercase transition-all duration-200 ${
              spotifyConnected
                ? "bg-[#1DB954]/10 text-[#1DB954] hover:bg-[#1DB954]/20"
                : "bg-surface-raised text-text-secondary hover:text-text-primary hover:bg-border"
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">
              {spotifyConnected ? "link_off" : "library_music"}
            </span>
            {spotifyConnected ? "Spotify'ı Ayır" : "Spotify Bağla"}
          </button>
        )}

        {user && (
          <button
            onClick={signOut}
            className="flex items-center justify-center gap-2 py-2 rounded-lg font-sans text-[10px] tracking-widest uppercase transition-all duration-200 bg-surface-raised text-text-secondary hover:text-text-primary hover:bg-border"
          >
            <span className="material-symbols-outlined text-[14px]">logout</span>
            Çıkış
          </button>
        )}

        {/* Tema Değiştirici */}
        <div className="flex justify-center py-1">
          <ThemeSwitcher />
        </div>

        {/* Dil seçici */}
        <div className="flex items-center gap-1">
          {langOptions.map((opt) => {
            const isLang = language === opt.code;
            return (
              <button
                key={opt.code}
                onClick={() => setLanguage(opt.code)}
                className="flex-1 py-1.5 rounded-lg text-center font-sans text-[9px] tracking-widest uppercase transition-all duration-200"
                style={
                  isLang
                    ? {
                        backgroundColor: "var(--surface-raised)",
                        color: "var(--text-primary)",
                        fontWeight: 600,
                      }
                    : { color: "var(--text-tertiary)" }
                }
              >
                {opt.name}
              </button>
            );
          })}
        </div>

        {/* Kullanıcı kimliği */}
        <div className="flex items-center gap-2.5 px-1">
          <div
            className="w-8 h-8 rounded-full overflow-hidden shrink-0"
            style={{ border: "1.5px solid var(--border)" }}
          >
            <img
              src={avatarUrl}
              alt="Avatar"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p
              className="font-sans text-[12px] font-medium leading-none truncate"
              style={{ color: "var(--text-primary)" }}
            >
              {displayName}
            </p>
            <p
              className="font-sans text-[9px] tracking-wide mt-0.5 truncate"
              style={{ color: "var(--text-tertiary)" }}
            >
              {user ? "Google ile bağlı" : "Misafir — yerel mod"}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
