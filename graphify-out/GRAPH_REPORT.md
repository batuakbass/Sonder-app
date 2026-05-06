# Graph Report - C:/Users/batuh/OneDrive/Desktop/Kozmos-App  (2026-05-04)

## Corpus Check
- Corpus is ~14,644 words - fits in a single context window. You may not need a graph.

## Summary
- 156 nodes · 206 edges · 10 communities detected
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- [[_COMMUNITY_Project Architecture & Design|Project Architecture & Design]]
- [[_COMMUNITY_View Components|View Components]]
- [[_COMMUNITY_Data Utils & Ledger Pages|Data Utils & Ledger Pages]]
- [[_COMMUNITY_Modal Logic & Handlers|Modal Logic & Handlers]]
- [[_COMMUNITY_Shared UI Components|Shared UI Components]]
- [[_COMMUNITY_Focus Timer Logic|Focus Timer Logic]]
- [[_COMMUNITY_Locale & i18n|Locale & i18n]]
- [[_COMMUNITY_Misc Utils|Misc Utils]]
- [[_COMMUNITY_Misc Utils|Misc Utils]]
- [[_COMMUNITY_Misc Utils|Misc Utils]]

## God Nodes (most connected - your core abstractions)
1. `useStore (Zustand Store)` - 31 edges
2. `Kozmos App Project Memory (CLAUDE.md)` - 20 edges
3. `AppShell (Root Page)` - 12 edges
4. `Sprint Context May 2026` - 10 edges
5. `formatMoney()` - 8 edges
6. `EntryModal Component` - 8 edges
7. `useDragDismiss()` - 7 edges
8. `formatMoney (Currency Formatter)` - 7 edges
9. `Kasa (Vault) Module` - 6 edges
10. `RootLayout (App Shell)` - 6 edges

## Surprising Connections (you probably didn't know these)
- `Sprint Context May 2026` --references--> `Finans Module`  [EXTRACTED]
  sprint_context.md → CLAUDE.md
- `Sprint Context May 2026` --references--> `AI Skill: playwright-skill`  [EXTRACTED]
  sprint_context.md → CLAUDE.md
- `Sprint Context May 2026` --references--> `KÃ¼ratÃ¶r Module`  [EXTRACTED]
  sprint_context.md → CLAUDE.md
- `Sprint Context May 2026` --references--> `Odak (Focus) Module`  [EXTRACTED]
  sprint_context.md → CLAUDE.md
- `Sprint Context May 2026` --references--> `AI Skill: huashu-design`  [EXTRACTED]
  sprint_context.md → CLAUDE.md

## Hyperedges (group relationships)
- **Kozmos Tech Stack** — concept_nextjs, concept_zustand, concept_tailwind, concept_framer_motion, concept_pwa [EXTRACTED 1.00]
- **Kozmos App Modules** — concept_kasa_module, concept_finans_module, concept_odak_module, concept_kurator_module [EXTRACTED 1.00]
- **Active AI Skills** — skill_impeccable, skill_huashu_design, skill_ui_ux_pro_max, skill_design_taste_frontend, skill_full_output_enforcement, skill_playwright [EXTRACTED 1.00]
- **Sprint May 2026 Completed Work** — concept_kasa_module, concept_bottom_nav, concept_pwa, concept_usestore, concept_framer_motion [EXTRACTED 1.00]
- **All components that read from useStore global state** — page_AppShell, BottomNav_BottomNav, TopHeader_TopHeader, EntryModal_EntryModal, AddGoalModal_AddGoalModal, AddInvestmentModal_AddInvestmentModal, AddNoteModal_AddNoteModal, VaultItemRow_VaultItemRow, AnalysisView_AnalysisView, GoalsView_GoalsView, InvestmentsView_InvestmentsView, JournalView_JournalView, VaultView_VaultView, FocusView_FocusView, CuratorView_CuratorView, CuratorMoviesView_CuratorMoviesView, CuratorPlaceholder_CuratorPlaceholder, FocusPlaceholder_FocusPlaceholder, VaultPlaceholder_VaultPlaceholder, ledger_all_page_AllTransactionsLedger, ledger_expenses_page_ExpensesLedger, goals_id_page_GoalDetail [EXTRACTED 1.00]
- **Modals using useDragDismiss bottom-sheet pattern** — EntryModal_EntryModal, AddGoalModal_AddGoalModal, AddInvestmentModal_AddInvestmentModal, AddNoteModal_AddNoteModal, useDragDismiss_useDragDismiss [EXTRACTED 1.00]
- **Components consuming formatMoney for currency display** — AnalysisView_AnalysisView, GoalsView_GoalsView, InvestmentsView_InvestmentsView, JournalView_JournalView, ledger_all_page_AllTransactionsLedger, ledger_expenses_page_ExpensesLedger, goals_id_page_GoalDetail [EXTRACTED 1.00]

## Communities (31 total, 6 thin omitted)

### Community 0 - "Project Architecture & Design"
Cohesion: 0.1
Nodes (33): Kozmos App Project Memory (CLAUDE.md), BottomNav (5 Tab Navigation), Dark Theme Design Language, Finans Module, Framer Motion, Kasa (Vault) Module, KÃ¼ratÃ¶r Module, Mobile-First 414px Design (+25 more)

### Community 1 - "View Components"
Cohesion: 0.14
Nodes (29): AnalysisView Component, CuratorMoviesView Component, CuratorPlaceholder Component, CuratorView Component, FocusPlaceholder Component, FocusView Component, GoalsView Component, HubTabs Component (+21 more)

### Community 3 - "Modal Logic & Handlers"
Cohesion: 0.19
Nodes (7): AddGoalModal(), dismiss(), handleSave(), AddNoteModal(), dismiss(), handleSave(), useDragDismiss()

### Community 4 - "Shared UI Components"
Cohesion: 0.35
Nodes (11): AddGoalModal Component, AddInvestmentModal Component, AddNoteModal Component, BottomNav Component, EntryModal Component, VaultItemRow Component, VaultView Component, RootLayout (App Shell) (+3 more)

## Knowledge Gaps
- **16 isolated node(s):** `Next.js Agent Rules (AGENTS.md)`, `Web CLAUDE.md (references AGENTS.md)`, `File Document Icon (SVG)`, `Globe/World Icon (SVG)`, `Next.js Wordmark Logo (SVG)` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `useStore (Zustand Store)` connect `View Components` to `Shared UI Components`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **What connects `Next.js Agent Rules (AGENTS.md)`, `Web CLAUDE.md (references AGENTS.md)`, `File Document Icon (SVG)` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Project Architecture & Design` be split into smaller, more focused modules?**
  _Cohesion score 0.1 - nodes in this community are weakly interconnected._
- **Should `View Components` be split into smaller, more focused modules?**
  _Cohesion score 0.14 - nodes in this community are weakly interconnected._
- **Should `Data Utils & Ledger Pages` be split into smaller, more focused modules?**
  _Cohesion score 0.1 - nodes in this community are weakly interconnected._