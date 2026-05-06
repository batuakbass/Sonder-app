"use client";

import { motion } from "framer-motion";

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
      className="flex gap-1 mx-4 mt-5 mb-1 p-1 rounded-xl overflow-x-auto no-scrollbar"
      style={{ backgroundColor: "rgba(255, 255, 255, 0.4)", backdropFilter: "blur(12px)", border: "1px solid rgba(255,255,255,0.5)" }}
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        return (
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: "spring", stiffness: 500, damping: 30 }}
            key={tab.key}
            onClick={() => onTabChange(tab.key)}
            className={`flex-1 flex-shrink-0 px-4 py-2 rounded-lg font-sans text-[12px] font-medium transition-colors whitespace-nowrap relative ${
              isActive ? "text-[#111827] shadow-sm bg-white" : "text-[#6B7280] hover:text-[#111827]"
            }`}
          >
            {tab.label}
          </motion.button>
        );
      })}
    </div>
  );
}
