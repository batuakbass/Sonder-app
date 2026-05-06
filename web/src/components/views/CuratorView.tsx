"use client";

import HubTabs from "@/components/HubTabs";
import { useStore } from "@/store/useStore";
import CuratorMoviesView from "./CuratorMoviesView";
import CuratorSeriesView from "./CuratorSeriesView";
import CuratorBooksView from "./CuratorBooksView";
import CuratorMusicView from "./CuratorMusicView";

export default function CuratorView() {
  const { activeCuratorTab, setActiveCuratorTab } = useStore();

  const curatorTabs = [
    { key: "movies", label: "Filmler" },
    { key: "series", label: "Diziler" },
    { key: "books", label: "Kitaplar" },
    { key: "music", label: "Müzik" },
  ];

  return (
    <div className="flex flex-col h-full bg-[#F8F9FA] page-enter pb-32">
      <HubTabs
        tabs={curatorTabs}
        activeTab={activeCuratorTab}
        onTabChange={(key) => setActiveCuratorTab(key as any)}
      />
      <div className="flex-1" key={activeCuratorTab}>
        {activeCuratorTab === "movies" && <CuratorMoviesView />}
        {activeCuratorTab === "series" && <CuratorSeriesView />}
        {activeCuratorTab === "books" && <CuratorBooksView />}
        {activeCuratorTab === "music" && <CuratorMusicView />}
      </div>
    </div>
  );
}
