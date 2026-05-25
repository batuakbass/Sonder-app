"use client";

import dynamic from "next/dynamic";
import HubTabs from "@/components/HubTabs";
import { useStore, type CuratorTab } from "@/store/useStore";
import CuratorMusicView from "./CuratorMusicView";

const CuratorMoviesView = dynamic(() => import("./CuratorMoviesView"), { ssr: false });
const CuratorSeriesView = dynamic(() => import("./CuratorSeriesView"), { ssr: false });
const CuratorBooksView = dynamic(() => import("./CuratorBooksView"), { ssr: false });

export default function CuratorView() {
  const { activeCuratorTab, setActiveCuratorTab } = useStore();

  const curatorTabs = [
    { key: "movies", label: "Filmler" },
    { key: "series", label: "Diziler" },
    { key: "books", label: "Kitaplar" },
    { key: "music", label: "Müzik" },
  ];

  return (
    <div className="flex flex-col h-full page-enter pb-32" style={{ backgroundColor: "var(--bg)" }}>
      {/* PC'de TopNavBar sekme barı görevini görüyor; mobilde burada gösterilir */}
      <div className="md:hidden">
        <HubTabs
          tabs={curatorTabs}
          activeTab={activeCuratorTab}
          onTabChange={(key) => setActiveCuratorTab(key as CuratorTab)}
        />
      </div>
      <div className="app-container flex-1 w-full" key={activeCuratorTab}>
        {activeCuratorTab === "movies" && <CuratorMoviesView />}
        {activeCuratorTab === "series" && <CuratorSeriesView />}
        {activeCuratorTab === "books" && <CuratorBooksView />}
        {activeCuratorTab === "music" && <CuratorMusicView />}
      </div>
    </div>
  );
}
