"use client";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/store/useStore";
import type { Language } from "@/store/locales";

import { motion } from "framer-motion";

export default function TopHeader() {
  const { t, language, setLanguage } = useStore();
  const [showLangMenu, setShowLangMenu] = useState(false);

  const langOptions: { code: Language; label: string }[] = [
    { code: "tr", label: "Türkçe"  },
    { code: "en", label: "English" },
    { code: "de", label: "Deutsch" },
  ];

  return (
    <div className="md:hidden w-full px-4 pt-4 sticky top-0 z-40">
      <motion.header
        className="flex justify-between items-center w-full px-4 py-3 rounded-2xl backdrop-blur-2xl shadow-[0_8px_32px_rgba(17,24,39,0.08)]"
        style={{
          backgroundColor: "rgba(255, 255, 255, 0.65)",
          border: "1px solid rgba(255, 255, 255, 0.4)",
        }}
      >
        {/* Avatar */}
        <div
          className="w-9 h-9 rounded-full overflow-hidden shrink-0 shadow-sm"
          style={{ border: "1.5px solid rgba(255, 255, 255, 0.8)" }}
        >
          <img
            alt="User Avatar"
            src="https://api.dicebear.com/7.x/notionists/svg?seed=kozmos&backgroundColor=F8F9FA"
            className="w-full h-full object-cover"
          />
        </div>

        {/* Marka adı */}
        <Link
          href="/"
          className="font-sans text-[16px] font-bold tracking-[0.15em] uppercase transition-opacity duration-300 hover:opacity-70 text-[#111827]"
        >
          {t.header_title}
        </Link>

        {/* Dil / Ayarlar */}
        <div className="relative">
        <button
          onClick={() => setShowLangMenu(!showLangMenu)}
          className="w-9 h-9 flex items-center justify-center rounded-xl transition-all duration-200"
          style={{ color: "oklch(44% 0.010 256)" }}
          onMouseEnter={(e) =>
            ((e.currentTarget as HTMLButtonElement).style.backgroundColor =
              "oklch(96.5% 0.008 248)")
          }
          onMouseLeave={(e) =>
            ((e.currentTarget as HTMLButtonElement).style.backgroundColor =
              "transparent")
          }
        >
          <span className="material-symbols-outlined text-[22px]">translate</span>
        </button>

        {showLangMenu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowLangMenu(false)} />
            <div
              className="absolute right-0 top-11 z-50 rounded-xl py-1.5 min-w-[160px] modal-enter overflow-hidden"
              style={{
                backgroundColor: "oklch(99.5% 0.003 248)",
                boxShadow: "var(--shadow-modal)",
                border: "1px solid oklch(95% 0.004 248)",
              }}
            >
              <div
                className="px-4 py-2"
                style={{ borderBottom: "1px solid oklch(95% 0.004 248)" }}
              >
                <span
                  className="font-sans text-[9px] tracking-widest uppercase"
                  style={{ color: "oklch(62% 0.007 256)" }}
                >
                  {t.settings_language}
                </span>
              </div>

              {langOptions.map((opt) => {
                const isActive = language === opt.code;
                return (
                  <button
                    key={opt.code}
                    onClick={() => { setLanguage(opt.code); setShowLangMenu(false); }}
                    className="w-full px-4 py-3 flex items-center gap-3 transition-colors duration-200"
                    style={{
                      color: isActive
                        ? "oklch(18% 0.012 256)"
                        : "oklch(44% 0.010 256)",
                    }}
                    onMouseEnter={(e) =>
                      ((e.currentTarget as HTMLButtonElement).style.backgroundColor =
                        "oklch(96.5% 0.008 248)")
                    }
                    onMouseLeave={(e) =>
                      ((e.currentTarget as HTMLButtonElement).style.backgroundColor =
                        "transparent")
                    }
                  >
                    <span className="font-sans text-[13px]">{opt.label}</span>
                    {isActive && (
                      <span
                        className="material-symbols-outlined text-[16px] icon-filled ml-auto"
                        style={{ color: "oklch(18% 0.012 256)" }}
                      >
                        check_circle
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
      </motion.header>
    </div>
  );
}
