# Legacy Finance / Focus / Vault Archive

Bu klasör, 2026-05-25'te Küratör + Profil odaklı yeniden tasarım kapsamında ana
projeden çıkarılan **Finans (Ledger)**, **Odak (Focus)** ve **Kasa (Vault)**
modüllerinin son hâlini barındırır.

## Niye burada?

- Kullanıcı kararı: "Finans/Odak/Kasa şimdilik rafa kalkıyor."
- Finans modülü, yapay zekâ tabanlı belge analizi ile sıfırdan yeniden yazılacak.
- Odak ve Kasa şu an için yol haritasında değil; tamamen silindi.
- Tarihsel referans, ileri besleme veri modeli ve UX kararları korunsun diye
  ana koddan ayırıp `docs/legacy-finance/` altına yedeklendi.

## İçerik

```
views/
  FocusView.tsx, FocusPlaceholder.tsx
  VaultView.tsx, VaultPlaceholder.tsx
  JournalView.tsx, AnalysisView.tsx, GoalsView.tsx, InvestmentsView.tsx
components/
  EntryModal.tsx              — gelir/gider girişi
  AddGoalModal.tsx            — hedef ekleme
  AddInvestmentModal.tsx      — yatırım ekleme
  AddNoteModal.tsx            — kasa notu ekleme
  VaultItemRow.tsx            — kasa kart satırı
routes/
  analysis/, goals/, investments/, ledger/, music-demo/
store/
  useStore.original.ts        — Transaction/Goal/Investment/Note/FocusSession/FocusTask alanları dahil
  locales.original.ts         — finans/odak/kasa locale anahtarları dahil
```

## Yeniden Diriliş Notları (gelecek-Batu için)

- **Finans v2**: AI ile geçmiş dolumu → kullanıcı banka PDF'i yükler, AI Transaction tablosunu
  doldurur. Mevcut `Transaction` şeması iyi bir başlangıç ama:
  - `mainCategory/subCategory` → AI tarafından sınıflandırılacak için enum yerine string-kategori sözlüğü iyi.
  - `balanceAfter` — AI dolumda hesaplanabilir, kalsın.
  - `currency` alanı YOK — v2'de eklenmeli (TRY/USD/EUR çoklu hesap).
- **Supabase tabloları**: transactions, goals, investments, notes, focus_sessions,
  focus_tasks, user_preferences — DB tablolarına dokunmadık (silinmedi). v2'de
  reuse / migration ile kullanılabilir.
- **API**: Bu modüllerin bağımsız API route'u yoktu — hepsi doğrudan Supabase
  client'tan okuyup yazıyordu. v2'de `/api/finance/*` katmanı planlanmalı.

Yedek tarihi: **2026-05-25**
Yedek nedeni: Sondera LifeOS → Küratör + Profil odaklı sadeleştirme.
