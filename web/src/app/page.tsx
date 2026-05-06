"use client";

import { useStore } from "@/store/useStore";
import HubTabs from "@/components/HubTabs";

// Ledger sub-views (inlined as components)
import JournalView from "@/components/views/JournalView";
import AnalysisView from "@/components/views/AnalysisView";
import GoalsView from "@/components/views/GoalsView";
import InvestmentsView from "@/components/views/InvestmentsView";

// Future module placeholders
import FocusView from "@/components/views/FocusView";
import VaultView from "@/components/views/VaultView";
import CuratorView from "@/components/views/CuratorView";

export default function AppShell() {
  const { activeModule, activeLedgerTab, setActiveLedgerTab, t } = useStore();

  const ledgerTabs = [
    { key: "journal", label: t.nav_journal },
    { key: "analysis", label: t.nav_analysis },
    { key: "goals", label: t.nav_goals },
    { key: "investments", label: t.nav_investments },
  ];

  // Render active module
  const renderModule = () => {
    switch (activeModule) {
      case "ledger":
        return (
          <div className="flex flex-col flex-1">
            <HubTabs
              tabs={ledgerTabs}
              activeTab={activeLedgerTab}
              onTabChange={(key) => setActiveLedgerTab(key as typeof activeLedgerTab)}
            />
            <div className="flex-1 page-enter" key={activeLedgerTab}>
              {activeLedgerTab === "journal" && <JournalView />}
              {activeLedgerTab === "analysis" && <AnalysisView />}
              {activeLedgerTab === "goals" && <GoalsView />}
              {activeLedgerTab === "investments" && <InvestmentsView />}
            </div>
          </div>
        );
      case "focus":
        return <FocusView />;
      case "vault":
        return <VaultView />;
      case "curator":
        return <CuratorView />;
      default:
        return null;
    }
  };

  return renderModule();
}
