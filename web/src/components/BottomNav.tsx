"use client";

import { useStore } from "@/store/useStore";
import { m } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";

export default function BottomNav() {
  const { setActiveModule, t } = useStore();
  const pathname = usePathname() ?? "/";
  const router = useRouter();

  const isOnProfile = pathname.startsWith("/profile");
  const isOnSearch = pathname.startsWith("/search");
  const isOnCurator = !isOnProfile && !isOnSearch;

  const goToCurator = () => {
    setActiveModule("curator");
    if (pathname !== "/") router.push("/");
  };

  const goToSearch = () => router.push("/search");
  const goToProfile = () => router.push("/profile?tab=movies");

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
        <NavButton
          icon="auto_awesome"
          label={t.nav_curator}
          active={isOnCurator}
          onClick={goToCurator}
        />

        {/* Orta arama FAB */}
        <m.button
          whileTap={{ scale: 0.94 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          onClick={goToSearch}
          className="flex flex-col items-center justify-center -mt-6"
          aria-label="Arama"
        >
          <div
            className="flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: isOnSearch ? "var(--pill-active)" : "var(--pill-active)",
              boxShadow: "0 8px 24px var(--pill-active-shadow)",
              opacity: isOnSearch ? 1 : 0.94,
            }}
          >
            <span
              className="material-symbols-outlined text-[26px] icon-filled"
              style={{ color: "var(--text-inverse)" }}
            >
              search
            </span>
          </div>
        </m.button>

        <NavButton
          icon="person"
          label={t.nav_profile}
          active={isOnProfile}
          onClick={goToProfile}
        />
      </div>
    </m.nav>
  );
}

function NavButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <m.button
      whileTap={{ scale: 0.95 }}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
      onClick={onClick}
      className="flex flex-col items-center justify-center w-20 pt-1.5 pb-0.5 relative"
      style={{ color: active ? "var(--text-primary)" : "var(--text-secondary)" }}
    >
      {active && (
        <m.div
          layoutId="bottom-nav-active"
          className="absolute -top-3 w-6 h-[2px] rounded-full"
          style={{ backgroundColor: "var(--text-primary)" }}
        />
      )}
      <span
        className={`material-symbols-outlined text-xl mb-1 transition-colors duration-200 ${
          active ? "icon-filled" : ""
        }`}
      >
        {icon}
      </span>
      <span className="font-sans text-[9px] font-semibold tracking-[0.14em] uppercase">
        {label}
      </span>
    </m.button>
  );
}
