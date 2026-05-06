"use client";

import { useStore } from "@/store/useStore";
import { motion } from "framer-motion";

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

  const handleFAB = () => {
    switch (activeModule) {
      case "ledger": setIsEntryModalOpen(true); break;
      case "vault":  setIsNoteModalOpen(true);  break;
      default: break;
    }
  };

  const fab = fabConfig[activeModule];

  return (
    <motion.nav
      className="md:hidden absolute bottom-0 left-0 w-full z-50 backdrop-blur-xl"
      style={{
        backgroundColor: "oklch(99.5% 0.003 248 / 0.92)",
        borderTop: "1px solid oklch(95% 0.004 248)",
      }}
    >
      <div className="flex items-end justify-around px-2 pb-7 pt-3">

        {/* İlk iki sekme */}
        {moduleConfig.slice(0, 2).map((mod) => {
          const isActive = activeModule === mod.key;
          return (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
              key={mod.key}
              onClick={() => setActiveModule(mod.key)}
              className="flex flex-col items-center justify-center w-16 pt-1.5 relative"
              style={{ color: isActive ? "#111827" : "#6B7280" }}
            >
              {/* Üst aktif çizgi */}
              {isActive && (
                <motion.div
                  layoutId="bottom-nav-active"
                  className="absolute -top-3 w-5 h-[2px] rounded-full"
                  style={{ backgroundColor: "#111827" }}
                />
              )}
              <span
                className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
                  isActive ? "icon-filled text-[#111827]" : ""
                }`}
              >
                {mod.icon}
              </span>
              <span
                className="font-sans text-[8px] font-medium tracking-[0.12em] uppercase"
              >
                {t[mod.localeKey]}
              </span>
            </motion.button>
          );
        })}

        {/* Merkez FAB */}
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          onClick={handleFAB}
          className="flex flex-col items-center justify-center -mt-7 group"
        >
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center transition-all duration-300"
            style={{
              backgroundColor: "oklch(18% 0.012 256)",
              boxShadow: "0 8px 24px oklch(18% 0.012 256 / 0.25)",
            }}
          >
            <span className="material-symbols-outlined text-2xl icon-filled text-white">
              {fab.icon}
            </span>
          </div>
        </motion.button>

        {/* Son iki sekme */}
        {moduleConfig.slice(2, 4).map((mod) => {
          const isActive = activeModule === mod.key;
          return (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
              key={mod.key}
              onClick={() => setActiveModule(mod.key)}
              className="flex flex-col items-center justify-center w-16 pt-1.5 relative"
              style={{ color: isActive ? "#111827" : "#6B7280" }}
            >
              {/* Üst aktif çizgi */}
              {isActive && (
                <motion.div
                  layoutId="bottom-nav-active"
                  className="absolute -top-3 w-5 h-[2px] rounded-full"
                  style={{ backgroundColor: "#111827" }}
                />
              )}
              <span
                className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
                  isActive ? "icon-filled text-[#111827]" : ""
                }`}
              >
                {mod.icon}
              </span>
              <span
                className="font-sans text-[8px] font-medium tracking-[0.12em] uppercase"
              >
                {t[mod.localeKey]}
              </span>
            </motion.button>
          );
        })}
      </div>
    </motion.nav>
  );
}
