"use client";

import { usePathname, useRouter } from "next/navigation";
import { MagnificationDock } from "./MagnificationDock";

export default function GlobalDock() {
  const router = useRouter();
  const pathname = usePathname();

  const dockItems = [
    {
      icon: <span className="material-symbols-outlined text-[24px]">home</span>,
      label: "Home",
      onClick: () => router.push("/"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">dashboard</span>,
      label: "Curator",
      onClick: () => router.push("/curator"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">inventory_2</span>,
      label: "Vault",
      onClick: () => router.push("/vault"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">auto_awesome</span>,
      label: "Music AI",
      onClick: () => router.push("/curator/music"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">flag</span>,
      label: "Goals",
      onClick: () => router.push("/goals"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">book</span>,
      label: "Journal",
      onClick: () => router.push("/journal"),
    },
    {
      icon: <span className="material-symbols-outlined text-[24px]">bar_chart</span>,
      label: "Investments",
      onClick: () => router.push("/ledger/investments"),
    },
  ];

  return (
    <div className="hidden md:flex fixed bottom-6 left-1/2 -translate-x-1/2 z-50 pointer-events-auto">
      <MagnificationDock items={dockItems} magnification={80} distance={150} baseItemSize={50} />
    </div>
  );
}
