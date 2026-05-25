export type Language = "tr" | "en" | "de";

export interface Locale {
  // Navigation — Super App Modules
  nav_ledger: string;
  nav_focus: string;
  nav_vault: string;
  nav_curator: string;
  nav_entry: string;

  // Ledger Hub Tabs
  nav_journal: string;
  nav_analysis: string;
  nav_goals: string;
  nav_investments: string;

  // Journal
  journal_total_wealth: string;
  journal_log_income: string;
  journal_add_funds: string;
  journal_source_placeholder: string;
  journal_confirm_deposit: string;
  journal_ledgers: string;
  journal_expenses_title: string;
  journal_expenses_subtitle: string;
  journal_all_title: string;
  journal_all_subtitle: string;
  journal_investments_title: string;
  journal_investments_subtitle: string;

  // Entry Modal
  entry_title: string;
  entry_amount_placeholder: string;
  entry_main_category: string;
  entry_sub_category: string;
  entry_sub_placeholder: string;
  entry_note: string;
  entry_note_placeholder: string;
  entry_save: string;

  // Categories
  cat_living: string;
  cat_dining: string;
  cat_tech: string;
  cat_transport: string;
  cat_entertainment: string;

  // Analysis
  analysis_title: string;
  analysis_monthly_limit: string;
  analysis_total_spent: string;
  analysis_of_limit: string;
  analysis_breakdown: string;
  analysis_no_expenses: string;

  // Goals
  goals_title: string;
  goals_subtitle: string;
  goals_top_priority: string;
  goals_needed: string;
  goals_claim: string;
  goals_insufficient: string;
  goals_queue: string;
  goals_no_active: string;
  goals_claimed: string;
  goals_add_title: string;
  goals_add_name: string;
  goals_add_name_placeholder: string;
  goals_add_price: string;
  goals_add_save: string;

  // Investments
  inv_title: string;
  inv_subtitle: string;
  inv_total_value: string;
  inv_total_pnl: string;
  inv_add: string;
  inv_add_title: string;
  inv_type: string;
  inv_symbol: string;
  inv_symbol_placeholder: string;
  inv_amount: string;
  inv_amount_placeholder: string;
  inv_buy_price: string;
  inv_buy_placeholder: string;
  inv_current_price: string;
  inv_current_placeholder: string;
  inv_save: string;
  inv_no_items: string;
  inv_profit: string;
  inv_loss: string;

  // Ledger
  ledger_back: string;
  ledger_expenses_only: string;
  ledger_combined: string;
  ledger_no_expenses: string;
  ledger_no_transactions: string;

  // Focus Module
  focus_title: string;
  focus_subtitle: string;
  focus_coming_soon: string;

  // Vault Module
  vault_title: string;
  vault_subtitle: string;
  vault_coming_soon: string;
  vault_all: string;
  vault_search_placeholder: string;
  vault_empty: string;
  vault_empty_hint: string;
  vault_new_note: string;
  vault_note_title_placeholder: string;
  vault_note_content_placeholder: string;
  vault_note_category: string;
  vault_save: string;
  vault_delete: string;
  vault_pin: string;
  vault_unpin: string;
  vault_edit: string;
  vault_updated: string;
  vault_pinned_section: string;

  // Curator Module
  curator_title: string;
  curator_subtitle: string;
  curator_coming_soon: string;

  // Settings & Common
  settings_language: string;
  header_title: string;
  common_tracking: string;
}

// ─── TÜRKÇE ───
const tr: Locale = {
  nav_ledger: "Finans",
  nav_focus: "Odak",
  nav_vault: "Kasa",
  nav_curator: "Küratör",
  nav_entry: "Kayıt",

  nav_journal: "Günlük",
  nav_analysis: "Analiz",
  nav_goals: "Hedefler",
  nav_investments: "Yatırımlar",

  journal_total_wealth: "Toplam Varlık",
  journal_log_income: "Gelir Ekle",
  journal_add_funds: "Para Girişi",
  journal_source_placeholder: "Kaynak (ör: Maaş, Freelance)",
  journal_confirm_deposit: "Onayla ve Ekle",
  journal_ledgers: "Defterler",
  journal_expenses_title: "Harcamalar",
  journal_expenses_subtitle: "Sadece giden para",
  journal_all_title: "Tüm İşlemler",
  journal_all_subtitle: "Gelen ve giden",
  journal_investments_title: "Yatırımlarım",
  journal_investments_subtitle: "Portföy takibi",

  entry_title: "Harcama Kaydet",
  entry_amount_placeholder: "0",
  entry_main_category: "Ana Kategori",
  entry_sub_category: "Alt Kategori",
  entry_sub_placeholder: "Opsiyonel",
  entry_note: "Not",
  entry_note_placeholder: "ör: Migros haftalık",
  entry_save: "Kaydet",

  cat_living: "Yaşam",
  cat_dining: "Yemek",
  cat_tech: "Teknoloji",
  cat_transport: "Ulaşım",
  cat_entertainment: "Eğlence",

  analysis_title: "Analiz",
  analysis_monthly_limit: "Aylık Limit",
  analysis_total_spent: "Toplam Harcama",
  analysis_of_limit: "limitin",
  analysis_breakdown: "Kategori Dağılımı",
  analysis_no_expenses: "Bu ay henüz harcama yok.",

  goals_title: "Hedefler",
  goals_subtitle: "Öncelikli istek listesi",
  goals_top_priority: "En Yüksek Öncelik",
  goals_needed: "gerekli",
  goals_claim: "Satın Al / Talep Et",
  goals_insufficient: "Yetersiz Bakiye",
  goals_queue: "Sıradakiler",
  goals_no_active: "Aktif hedef yok.",
  goals_claimed: "Tamamlanan",
  goals_add_title: "Yeni Hedef",
  goals_add_name: "Hedef Adı",
  goals_add_name_placeholder: "ör: Yeni Laptop",
  goals_add_price: "Hedef Fiyatı (₺)",
  goals_add_save: "Hedefi Ekle",

  inv_title: "Yatırımlarım",
  inv_subtitle: "Portföy Özeti",
  inv_total_value: "Toplam Değer",
  inv_total_pnl: "Toplam K/Z",
  inv_add: "Yatırım Ekle",
  inv_add_title: "Yeni Yatırım",
  inv_type: "Tür",
  inv_symbol: "Sembol / İsim",
  inv_symbol_placeholder: "ör: XAUUSD, THYAO",
  inv_amount: "Miktar",
  inv_amount_placeholder: "ör: 10 gram, 50 adet",
  inv_buy_price: "Ort. Alış Fiyatı (₺)",
  inv_buy_placeholder: "0",
  inv_current_price: "Güncel Fiyat (₺)",
  inv_current_placeholder: "0",
  inv_save: "Kaydet",
  inv_no_items: "Henüz yatırım eklenmedi.",
  inv_profit: "Kâr",
  inv_loss: "Zarar",

  ledger_back: "Geri",
  ledger_expenses_only: "Sadece harcamalar",
  ledger_combined: "Birleşik defter",
  ledger_no_expenses: "Henüz harcama kaydı yok.",
  ledger_no_transactions: "Henüz işlem kaydı yok.",

  focus_title: "Odak Modu",
  focus_subtitle: "Derin çalışma zamanlayıcısı",
  focus_coming_soon: "Odak modülü yakında aktif olacak. Pomodoro zamanlayıcısı, kategori takibi ve zaman analizi ile verimliliğini ölç.",

  vault_title: "Kasa",
  vault_subtitle: "Notlar, listeler ve fikirler",
  vault_coming_soon: "Kasa modülü yakında aktif olacak.",
  vault_all: "Tümü",
  vault_search_placeholder: "Notlarda ara...",
  vault_empty: "Kasanız boş",
  vault_empty_hint: "Aşağıdaki butonla ilk notunuzu oluşturun. Alışveriş listeleri, fikirler, tarifler ve daha fazlası.",
  vault_new_note: "Yeni Not",
  vault_note_title_placeholder: "Başlık",
  vault_note_content_placeholder: "Yazın... (checkbox için - [ ] kullanın)",
  vault_note_category: "Kategori",
  vault_save: "Kaydet",
  vault_delete: "Sil",
  vault_pin: "Sabitle",
  vault_unpin: "Sabitlendi",
  vault_edit: "Düzenle",
  vault_updated: "güncellendi",
  vault_pinned_section: "Sabitlenenler",

  curator_title: "Küratör",
  curator_subtitle: "Yapay zeka destekli öneriler",
  curator_coming_soon: "Küratör modülü yakında aktif olacak. Spotify, film verileri ve yapay zeka ile kişiselleştirilmiş keşifler.",

  settings_language: "Dil",
  header_title: "SONDERA",
  common_tracking: "takip",
};

// ─── ENGLISH ───
const en: Locale = {
  nav_ledger: "Ledger",
  nav_focus: "Focus",
  nav_vault: "Vault",
  nav_curator: "Curator",
  nav_entry: "Entry",

  nav_journal: "Journal",
  nav_analysis: "Analysis",
  nav_goals: "Goals",
  nav_investments: "Investments",

  journal_total_wealth: "Total Wealth",
  journal_log_income: "Log Income",
  journal_add_funds: "Add Funds",
  journal_source_placeholder: "Source (e.g., Salary, Freelance)",
  journal_confirm_deposit: "Confirm Deposit",
  journal_ledgers: "Ledgers",
  journal_expenses_title: "Expenses",
  journal_expenses_subtitle: "Money out only",
  journal_all_title: "All Transactions",
  journal_all_subtitle: "In and out",
  journal_investments_title: "My Investments",
  journal_investments_subtitle: "Portfolio tracking",

  entry_title: "Log Expense",
  entry_amount_placeholder: "0",
  entry_main_category: "Main Category",
  entry_sub_category: "Sub-Category",
  entry_sub_placeholder: "Optional",
  entry_note: "Note",
  entry_note_placeholder: "e.g., Weekly groceries",
  entry_save: "Save",

  cat_living: "Living",
  cat_dining: "Dining",
  cat_tech: "Tech",
  cat_transport: "Transport",
  cat_entertainment: "Entertainment",

  analysis_title: "Analysis",
  analysis_monthly_limit: "Monthly Limit",
  analysis_total_spent: "Total Spent",
  analysis_of_limit: "of limit",
  analysis_breakdown: "Category Breakdown",
  analysis_no_expenses: "No expenses this month.",

  goals_title: "Goals",
  goals_subtitle: "Prioritized wishlist",
  goals_top_priority: "Top Priority",
  goals_needed: "needed",
  goals_claim: "Purchase / Claim",
  goals_insufficient: "Insufficient Funds",
  goals_queue: "Queue",
  goals_no_active: "No active goals.",
  goals_claimed: "Completed",
  goals_add_title: "New Goal",
  goals_add_name: "Goal Name",
  goals_add_name_placeholder: "e.g., New Laptop",
  goals_add_price: "Target Price (₺)",
  goals_add_save: "Add Goal",

  inv_title: "My Investments",
  inv_subtitle: "Portfolio Overview",
  inv_total_value: "Total Value",
  inv_total_pnl: "Total P/L",
  inv_add: "Add Investment",
  inv_add_title: "New Investment",
  inv_type: "Type",
  inv_symbol: "Symbol / Name",
  inv_symbol_placeholder: "e.g., XAUUSD, AAPL",
  inv_amount: "Quantity",
  inv_amount_placeholder: "e.g., 10 grams, 50 shares",
  inv_buy_price: "Avg. Buy Price (₺)",
  inv_buy_placeholder: "0",
  inv_current_price: "Current Price (₺)",
  inv_current_placeholder: "0",
  inv_save: "Save",
  inv_no_items: "No investments added yet.",
  inv_profit: "Profit",
  inv_loss: "Loss",

  ledger_back: "Back",
  ledger_expenses_only: "Expenses only",
  ledger_combined: "Combined ledger",
  ledger_no_expenses: "No expenses recorded yet.",
  ledger_no_transactions: "No transactions yet.",

  focus_title: "Focus Mode",
  focus_subtitle: "Deep work timer",
  focus_coming_soon: "Focus module coming soon. Track your deep work sessions with a Pomodoro timer, category tracking, and time analytics.",

  vault_title: "Vault",
  vault_subtitle: "Notes, lists & ideas",
  vault_coming_soon: "Vault module coming soon.",
  vault_all: "All",
  vault_search_placeholder: "Search notes...",
  vault_empty: "Your vault is empty",
  vault_empty_hint: "Create your first note with the button below. Shopping lists, ideas, recipes and more.",
  vault_new_note: "New Note",
  vault_note_title_placeholder: "Title",
  vault_note_content_placeholder: "Write... (use - [ ] for checkboxes)",
  vault_note_category: "Category",
  vault_save: "Save",
  vault_delete: "Delete",
  vault_pin: "Pin",
  vault_unpin: "Pinned",
  vault_edit: "Edit",
  vault_updated: "updated",
  vault_pinned_section: "Pinned",

  curator_title: "Curator",
  curator_subtitle: "AI-powered recommendations",
  curator_coming_soon: "Curator module coming soon. Personalized discoveries powered by Spotify, film data, and artificial intelligence.",

  settings_language: "Language",
  header_title: "SONDERA",
  common_tracking: "tracking",
};

// ─── DEUTSCH ───
const de: Locale = {
  nav_ledger: "Finanzen",
  nav_focus: "Fokus",
  nav_vault: "Tresor",
  nav_curator: "Kurator",
  nav_entry: "Eintrag",

  nav_journal: "Journal",
  nav_analysis: "Analyse",
  nav_goals: "Ziele",
  nav_investments: "Anlagen",

  journal_total_wealth: "Gesamtvermögen",
  journal_log_income: "Einnahme buchen",
  journal_add_funds: "Geld einzahlen",
  journal_source_placeholder: "Quelle (z.B. Gehalt, Freelance)",
  journal_confirm_deposit: "Bestätigen",
  journal_ledgers: "Bücher",
  journal_expenses_title: "Ausgaben",
  journal_expenses_subtitle: "Nur Abgänge",
  journal_all_title: "Alle Transaktionen",
  journal_all_subtitle: "Ein- und Ausgänge",
  journal_investments_title: "Meine Anlagen",
  journal_investments_subtitle: "Portfolioübersicht",

  entry_title: "Ausgabe buchen",
  entry_amount_placeholder: "0",
  entry_main_category: "Hauptkategorie",
  entry_sub_category: "Unterkategorie",
  entry_sub_placeholder: "Optional",
  entry_note: "Notiz",
  entry_note_placeholder: "z.B. Wocheneinkauf",
  entry_save: "Speichern",

  cat_living: "Wohnen",
  cat_dining: "Essen",
  cat_tech: "Technik",
  cat_transport: "Transport",
  cat_entertainment: "Unterhaltung",

  analysis_title: "Analyse",
  analysis_monthly_limit: "Monatslimit",
  analysis_total_spent: "Gesamtausgaben",
  analysis_of_limit: "des Limits",
  analysis_breakdown: "Kategorieaufteilung",
  analysis_no_expenses: "Keine Ausgaben diesen Monat.",

  goals_title: "Ziele",
  goals_subtitle: "Priorisierte Wunschliste",
  goals_top_priority: "Höchste Priorität",
  goals_needed: "benötigt",
  goals_claim: "Kaufen / Beanspruchen",
  goals_insufficient: "Unzureichendes Vermögen",
  goals_queue: "Warteschlange",
  goals_no_active: "Keine aktiven Ziele.",
  goals_claimed: "Erledigt",
  goals_add_title: "Neues Ziel",
  goals_add_name: "Zielname",
  goals_add_name_placeholder: "z.B. Neuer Laptop",
  goals_add_price: "Zielpreis (₺)",
  goals_add_save: "Ziel hinzufügen",

  inv_title: "Meine Anlagen",
  inv_subtitle: "Portfolioübersicht",
  inv_total_value: "Gesamtwert",
  inv_total_pnl: "Gesamt G/V",
  inv_add: "Anlage hinzufügen",
  inv_add_title: "Neue Anlage",
  inv_type: "Typ",
  inv_symbol: "Symbol / Name",
  inv_symbol_placeholder: "z.B. XAUUSD, SAP",
  inv_amount: "Menge",
  inv_amount_placeholder: "z.B. 10 Gramm, 50 Stück",
  inv_buy_price: "Ø Kaufpreis (₺)",
  inv_buy_placeholder: "0",
  inv_current_price: "Aktueller Preis (₺)",
  inv_current_placeholder: "0",
  inv_save: "Speichern",
  inv_no_items: "Noch keine Anlagen hinzugefügt.",
  inv_profit: "Gewinn",
  inv_loss: "Verlust",

  ledger_back: "Zurück",
  ledger_expenses_only: "Nur Ausgaben",
  ledger_combined: "Kombiniertes Buch",
  ledger_no_expenses: "Noch keine Ausgaben erfasst.",
  ledger_no_transactions: "Noch keine Transaktionen.",

  focus_title: "Fokus-Modus",
  focus_subtitle: "Timer für Tiefenarbeit",
  focus_coming_soon: "Fokus-Modul kommt bald. Verfolge deine Tiefenarbeit mit einem Pomodoro-Timer, Kategorien und Zeitanalyse.",

  vault_title: "Tresor",
  vault_subtitle: "Notizen, Listen & Ideen",
  vault_coming_soon: "Tresor-Modul kommt bald.",
  vault_all: "Alle",
  vault_search_placeholder: "Notizen durchsuchen...",
  vault_empty: "Ihr Tresor ist leer",
  vault_empty_hint: "Erstellen Sie Ihre erste Notiz mit der Schaltfläche unten. Einkaufslisten, Ideen, Rezepte und mehr.",
  vault_new_note: "Neue Notiz",
  vault_note_title_placeholder: "Titel",
  vault_note_content_placeholder: "Schreiben... (verwenden Sie - [ ] für Checkboxen)",
  vault_note_category: "Kategorie",
  vault_save: "Speichern",
  vault_delete: "Löschen",
  vault_pin: "Anheften",
  vault_unpin: "Angeheftet",
  vault_edit: "Bearbeiten",
  vault_updated: "aktualisiert",
  vault_pinned_section: "Angeheftet",

  curator_title: "Kurator",
  curator_subtitle: "KI-gestützte Empfehlungen",
  curator_coming_soon: "Kurator-Modul kommt bald. Personalisierte Entdeckungen basierend auf Spotify, Filmdaten und künstlicher Intelligenz.",

  settings_language: "Sprache",
  header_title: "SONDERA",
  common_tracking: "Verfolgung",
};

export const locales: Record<Language, Locale> = { tr, en, de };
