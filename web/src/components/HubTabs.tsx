"use client";

import { m } from "framer-motion";

type Tab = { key: string; label: string };

interface HubTabsProps {
  tabs: Tab[];
  activeTab: string;
  onTabChange: (key: string) => void;
}

export default function HubTabs({ tabs, activeTab, onTabChange }: HubTabsProps) {
  return (
    /* iOS-style segmented control — off-white kap, beyaz aktif pill */
    <div
      className="flex gap-1 mx-4 mt-5 mb-1 p-1 rounded-xl overflow-x-auto no-scrollbar bg-white/30 dark:bg-black/35 backdrop-blur-xl border border-white/40 dark:border-white/5"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        return (
          <m.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: "spring", stiffness: 500, damping: 30 }}
            key={tab.key}
            onClick={() => onTabChange(tab.key)}
            className={`flex-1 flex-shrink-0 px-4 py-2 rounded-lg font-sans text-[12px] font-medium transition-colors whitespace-nowrap relative ${
              isActive ? "text-text-primary shadow-sm bg-white" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {tab.label}
          </m.button>
        );
      })}
    </div>
  );
}
