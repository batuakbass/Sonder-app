-- ============================================================
-- KOZMOS APP — FAZ 2 SQL (Sadece yeni tablolar)
-- Supabase Dashboard → SQL Editor → New Query → Çalıştır
-- ============================================================

-- 6. Kullanıcı Tercihleri
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  cash_balance     NUMERIC(12,2) NOT NULL DEFAULT 0,
  monthly_limit    NUMERIC(12,2) NOT NULL DEFAULT 5000,
  language         TEXT NOT NULL DEFAULT 'tr',
  main_categories  JSONB NOT NULL DEFAULT '["Yaşam","Yemek","Teknoloji","Ulaşım","Eğlence"]',
  sub_categories   JSONB NOT NULL DEFAULT '["Market","Kira","Fatura","Kahve","Restoran","Online Alışveriş"]',
  vault_categories JSONB NOT NULL DEFAULT '["Genel","Alışveriş","Fikirler","Tarifler","Proje"]',
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Finansal İşlemler
CREATE TABLE IF NOT EXISTS public.transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('income','expense')),
  amount         NUMERIC(12,2) NOT NULL,
  main_category  TEXT NOT NULL,
  sub_category   TEXT,
  note           TEXT,
  date           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  balance_after  NUMERIC(12,2) NOT NULL,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Tasarruf Hedefleri
CREATE TABLE IF NOT EXISTS public.goals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  target_amount  NUMERIC(12,2) NOT NULL,
  is_claimed     BOOLEAN NOT NULL DEFAULT false,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- 9. Yatırımlar
CREATE TABLE IF NOT EXISTS public.investments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type           TEXT NOT NULL,
  symbol         TEXT NOT NULL,
  amount         NUMERIC(18,6) NOT NULL,
  avg_buy_price  NUMERIC(18,6) NOT NULL,
  current_price  NUMERIC(18,6) NOT NULL,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Kasa Notları & Görevler
CREATE TABLE IF NOT EXISTS public.notes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type         TEXT NOT NULL DEFAULT 'note' CHECK (type IN ('note','task')),
  title        TEXT NOT NULL,
  content      TEXT NOT NULL DEFAULT '',
  category     TEXT NOT NULL DEFAULT 'Genel',
  is_pinned    BOOLEAN NOT NULL DEFAULT false,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- 11. Odak Oturumları
CREATE TABLE IF NOT EXISTS public.focus_sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id          TEXT,
  task_title       TEXT,
  category         TEXT,
  duration_minutes INTEGER NOT NULL,
  date             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Odak Görevleri
CREATE TABLE IF NOT EXISTS public.focus_tasks (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  category     TEXT NOT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- 13. Müzik Profili
CREATE TABLE IF NOT EXISTS public.music_profiles (
  user_id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  taste_profile    JSONB NOT NULL DEFAULT '{}',
  track_library    JSONB NOT NULL DEFAULT '{}',
  music_collection JSONB NOT NULL DEFAULT '[]',
  collections      JSONB NOT NULL DEFAULT '[]',
  listen_history   JSONB NOT NULL DEFAULT '[]',
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- RLS
-- ============================================================

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investments       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.focus_sessions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.focus_tasks       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.music_profiles    ENABLE ROW LEVEL SECURITY;

-- user_preferences
DROP POLICY IF EXISTS "prefs_select" ON public.user_preferences;
DROP POLICY IF EXISTS "prefs_insert" ON public.user_preferences;
DROP POLICY IF EXISTS "prefs_update" ON public.user_preferences;
CREATE POLICY "prefs_select" ON public.user_preferences FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "prefs_insert" ON public.user_preferences FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "prefs_update" ON public.user_preferences FOR UPDATE USING (auth.uid() = user_id);

-- transactions
DROP POLICY IF EXISTS "tx_select" ON public.transactions;
DROP POLICY IF EXISTS "tx_insert" ON public.transactions;
DROP POLICY IF EXISTS "tx_delete" ON public.transactions;
CREATE POLICY "tx_select" ON public.transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "tx_insert" ON public.transactions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "tx_delete" ON public.transactions FOR DELETE USING (auth.uid() = user_id);

-- goals
DROP POLICY IF EXISTS "goals_select" ON public.goals;
DROP POLICY IF EXISTS "goals_insert" ON public.goals;
DROP POLICY IF EXISTS "goals_update" ON public.goals;
DROP POLICY IF EXISTS "goals_delete" ON public.goals;
CREATE POLICY "goals_select" ON public.goals FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "goals_insert" ON public.goals FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "goals_update" ON public.goals FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "goals_delete" ON public.goals FOR DELETE USING (auth.uid() = user_id);

-- investments
DROP POLICY IF EXISTS "inv_select" ON public.investments;
DROP POLICY IF EXISTS "inv_insert" ON public.investments;
DROP POLICY IF EXISTS "inv_update" ON public.investments;
DROP POLICY IF EXISTS "inv_delete" ON public.investments;
CREATE POLICY "inv_select" ON public.investments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "inv_insert" ON public.investments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "inv_update" ON public.investments FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "inv_delete" ON public.investments FOR DELETE USING (auth.uid() = user_id);

-- notes
DROP POLICY IF EXISTS "notes_select" ON public.notes;
DROP POLICY IF EXISTS "notes_insert" ON public.notes;
DROP POLICY IF EXISTS "notes_update" ON public.notes;
DROP POLICY IF EXISTS "notes_delete" ON public.notes;
CREATE POLICY "notes_select" ON public.notes FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "notes_insert" ON public.notes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "notes_update" ON public.notes FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "notes_delete" ON public.notes FOR DELETE USING (auth.uid() = user_id);

-- focus_sessions
DROP POLICY IF EXISTS "fsess_select" ON public.focus_sessions;
DROP POLICY IF EXISTS "fsess_insert" ON public.focus_sessions;
CREATE POLICY "fsess_select" ON public.focus_sessions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "fsess_insert" ON public.focus_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);

-- focus_tasks
DROP POLICY IF EXISTS "ftask_select" ON public.focus_tasks;
DROP POLICY IF EXISTS "ftask_insert" ON public.focus_tasks;
DROP POLICY IF EXISTS "ftask_update" ON public.focus_tasks;
DROP POLICY IF EXISTS "ftask_delete" ON public.focus_tasks;
CREATE POLICY "ftask_select" ON public.focus_tasks FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "ftask_insert" ON public.focus_tasks FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ftask_update" ON public.focus_tasks FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "ftask_delete" ON public.focus_tasks FOR DELETE USING (auth.uid() = user_id);

-- music_profiles
DROP POLICY IF EXISTS "music_select" ON public.music_profiles;
DROP POLICY IF EXISTS "music_insert" ON public.music_profiles;
DROP POLICY IF EXISTS "music_update" ON public.music_profiles;
CREATE POLICY "music_select" ON public.music_profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "music_insert" ON public.music_profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "music_update" ON public.music_profiles FOR UPDATE USING (auth.uid() = user_id);

-- ============================================================
-- UPDATED_AT TRİGGERLARI
-- ============================================================

CREATE OR REPLACE TRIGGER user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE OR REPLACE TRIGGER investments_updated_at
  BEFORE UPDATE ON public.investments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE OR REPLACE TRIGGER notes_updated_at
  BEFORE UPDATE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE OR REPLACE TRIGGER music_profiles_updated_at
  BEFORE UPDATE ON public.music_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
