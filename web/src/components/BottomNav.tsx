"use client";

import { useStore } from "@/store/useStore";
import { m } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";

type Module = "ledger" | "focus" | "vault" | "curator";

const moduleConfig: {
  key: Module;
  icon: string;
  localeKey: "nav_ledger" | "nav_focus" | "nav_vault" | "nav_curator";
}[] = [
  { key: "ledger",  icon: "account_balance_wallet", localeKey: "nav_ledger"  },
  { key: "focus",   icon: "timer",                  localeKey: "nav_focus"   },
  { key: "vault",   icon: "inventory_2",             localeKey: "nav_vault"   },
  { key: "curator", icon: "auto_awesome",            localeKey: "nav_curator" },
];

const fabConfig: Record<Module, { icon: string }> = {
  ledger:  { icon: "add_circle"  },
  focus:   { icon: "play_circle" },
  vault:   { icon: "note_add"    },
  curator: { icon: "lightbulb"   },
};

export default function BottomNav() {
  const {
    activeModule, setActiveModule,
    setIsEntryModalOpen, setIsNoteModalOpen,
    t,
  } = useStore();

  const pathname = usePathname();
  const router = useRouter();
  const isOnProfile = pathname?.startsWith("/profile") ?? false;

  const goToModule = (key: Module) => {
    setActiveModule(key);
    if (pathname && pathname !== "/") router.push("/");
  };

  const goToProfile = () => router.push("/profile?tab=movies");

  const handleFAB = () => {
    switch (activeModule) {
      case "ledger": setIsEntryModalOpen(true); break;
      case "vault":  setIsNoteModalOpen(true);  break;
      default: break;
    }
  };

  const fab = fabConfig[activeModule];

  return (
    <m.nav
      className="md:hidden fixed left-3 right-3 z-50 backdrop-blur-2xl rounded-[28px] overflow-hidden"
      style={{
        bottom: "max(env(safe-area-inset-bottom, 0px), 12px)",
        backgroundColor: "var(--header-bg)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "var(--shadow-float)",
      }}
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
    >
      <div className="flex items-end justify-around px-2 pt-3 pb-3">

        {/* İlk iki sekme */}
        {moduleConfig.slice(0, 2).map((mod) => {
          const isActive = !isOnProfile && activeModule === mod.key;
          return (
            <m.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
              key={mod.key}
              onClick={() => goToModule(mod.key)}
              className="flex flex-col items-center justify-center w-16 pt-1.5 relative"
              style={{ color: isActive ? "var(--text-primary)" : "var(--text-secondary)" }}
            >
              {/* Üst aktif çizgi */}
              {isActive && (
                <m.div
                  layoutId="bottom-nav-active"
                  className="absolute -top-3 w-5 h-[2px] rounded-full"
                  style={{ backgroundColor: "var(--text-primary)" }}
                />
              )}
              <span
                className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
                  isActive ? "icon-filled" : ""
                }`}
              >
                {mod.icon}
              </span>
              <span
                className="font-sans text-[8px] font-medium tracking-[0.12em] uppercase"
              >
                {t[mod.localeKey]}
              </span>
            </m.button>
          );
        })}

        {/* Merkez FAB */}
        <m.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          onClick={handleFAB}
          className="flex flex-col items-center justify-center -mt-7 group"
        >
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center transition-all duration-300"
            style={{
              backgroundColor: "var(--pill-active)",
              boxShadow: "0 8px 24px var(--pill-active-shadow)",
            }}
          >
            <span className="material-symbols-outlined text-2xl icon-filled text-text-inverse">
              {fab.icon}
            </span>
          </div>
        </m.button>

        {/* Son iki sekme */}
        {moduleConfig.slice(2, 4).map((mod) => {
          const isActive = !isOnProfile && activeModule === mod.key;
          return (
            <m.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
              key={mod.key}
              onClick={() => goToModule(mod.key)}
              className="flex flex-col items-center justify-center w-16 pt-1.5 relative"
              style={{ color: isActive ? "var(--text-primary)" : "var(--text-secondary)" }}
            >
              {/* Üst aktif çizgi */}
              {isActive && (
                <m.div
                  layoutId="bottom-nav-active"
                  className="absolute -top-3 w-5 h-[2px] rounded-full"
                  style={{ backgroundColor: "var(--text-primary)" }}
                />
              )}
              <span
                className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
                  isActive ? "icon-filled" : ""
                }`}
              >
                {mod.icon}
              </span>
              <span
                className="font-sans text-[8px] font-medium tracking-[0.12em] uppercase"
              >
                {t[mod.localeKey]}
              </span>
            </m.button>
          );
        })}

        {/* Profil sekmesi — ayrı tab */}
        <m.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          onClick={goToProfile}
          className="flex flex-col items-center justify-center w-14 pt-1.5 relative"
          style={{ color: isOnProfile ? "var(--text-primary)" : "var(--text-secondary)" }}
        >
          {isOnProfile && (
            <m.div
              layoutId="bottom-nav-active"
              className="absolute -top-3 w-5 h-[2px] rounded-full"
              style={{ backgroundColor: "var(--text-primary)" }}
            />
          )}
          <span
            className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
              isOnProfile ? "icon-filled" : ""
            }`}
          >
            person
          </span>
          <span className="font-sans text-[8px] font-medium tracking-[0.12em] uppercase">
            Profil
          </span>
        </m.button>
      </div>
    </m.nav>
  );
}
