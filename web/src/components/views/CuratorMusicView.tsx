"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore } from "@/store/useMusicStore";

const MusicOnboardingView = dynamic(() => import("@/components/views/MusicOnboardingView"), { ssr: false });
const MusicDiscoveryView = dynamic(() => import("@/components/views/MusicDiscoveryView"), { ssr: false });
const MusicCollectionsView = dynamic(() => import("@/components/views/MusicCollectionsView"), { ssr: false });
const MusicPromptView = dynamic(() => import("@/components/views/MusicPromptView"), { ssr: false });
const SpotifyPanelView = dynamic(() => import("@/components/views/SpotifyPanelView"), { ssr: false });

type MusicTab = "discover" | "vibe" | "prompt" | "collections";

const TABS: { key: MusicTab; label: string; icon: string }[] = [
  { key: "discover",    label: "Keşfet",   icon: "explore" },
  { key: "vibe",        label: "Spotify",  icon: "library_music" },
  { key: "prompt",      label: "Hayal Et", icon: "auto_awesome" },
  { key: "collections", label: "DNA",      icon: "graphic_eq" },
];

export default function CuratorMusicView() {
  const { tasteProfile } = useMusicStore();
  const [activeTab, setActiveTab] = useState<MusicTab>("discover");

  return (
    <div className="flex flex-col min-h-full bg-[#F8F9FA]">
      {/* Tab seçici */}
      <div
        className="sticky top-0 backdrop-blur-xl z-10 px-5 pt-4 pb-0"
        style={{
          backgroundColor: "oklch(99.5% 0.003 248 / 0.92)",
          borderBottom: "1px solid oklch(95% 0.004 248)",
        }}
      >
        <div className="flex gap-0 md:justify-center md:gap-12">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className="relative flex-1 md:flex-none md:w-32 flex flex-col items-center gap-1 pb-3 pt-1 group"
            >
              <span
                className={`material-symbols-outlined text-[18px] transition-colors duration-200 ${activeTab === tab.key ? "icon-filled" : ""}`}
                style={{ color: activeTab === tab.key ? "oklch(18% 0.012 256)" : "oklch(62% 0.007 256)" }}
              >
                {tab.icon}
              </span>
              <span
                className="font-sans text-[9px] tracking-[0.14em] uppercase transition-colors duration-200"
                style={{ color: activeTab === tab.key ? "oklch(18% 0.012 256)" : "oklch(62% 0.007 256)" }}
              >
                {tab.label}
              </span>
              {activeTab === tab.key && (
                <m.div
                  layoutId="tab-indicator"
                  className="absolute bottom-0 left-4 right-4 h-[2px] rounded-full"
                  style={{ backgroundColor: "oklch(18% 0.012 256)" }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                />
              )}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === "discover" && (
          <m.div
            key="discover"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.22 }}
            className="flex-1"
          >
            {tasteProfile.onboardingCompleted
              ? <MusicDiscoveryView />
              : <MusicOnboardingView />}
          </m.div>
        )}
        {activeTab === "vibe" && (
          <m.div
            key="vibe"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.22 }}
            className="flex-1"
          >
            <SpotifyPanelView />
          </m.div>
        )}
        {activeTab === "prompt" && (
          <m.div
            key="prompt"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.22 }}
            className="flex-1"
          >
            <MusicPromptView />
          </m.div>
        )}
        {activeTab === "collections" && (
          <m.div
            key="collections"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.22 }}
            className="flex-1"
          >
            <MusicCollectionsView />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
