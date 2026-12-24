-- ============================================================
-- KOZMOS APP — SUPABASE SQL KURULUMU
-- Çalıştır: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- 1. Profil tablosu (auth.users'a bağlı)
CREATE TABLE IF NOT EXISTS public.profiles (
  id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  spotify_id TEXT,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Filmler
CREATE TABLE IF NOT EXISTS public.movies (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tmdb_id    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  poster_url TEXT,
  year       TEXT,
  overview   TEXT,
  status     TEXT NOT NULL DEFAULT 'backlog'
             CHECK (status IN ('backlog', 'in_progress', 'completed')),
  rating     INTEGER CHECK (rating >= 1 AND rating <= 5),
  dna        JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, tmdb_id)
);

-- 3. Diziler
CREATE TABLE IF NOT EXISTS public.series (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tmdb_id    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  poster_url TEXT,
  year       TEXT,
  overview   TEXT,
  status     TEXT NOT NULL DEFAULT 'backlog'
             CHECK (status IN ('backlog', 'in_progress', 'completed')),
  rating     INTEGER CHECK (rating >= 1 AND rating <= 5),
  dna        JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, tmdb_id)
);

-- 4. Kitaplar
CREATE TABLE IF NOT EXISTS public.books (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  google_books_id TEXT NOT NULL,
  title           TEXT NOT NULL,
  author          TEXT,
  cover_url       TEXT,
  year            TEXT,
  overview        TEXT,
  status          TEXT NOT NULL DEFAULT 'backlog'
                  CHECK (status IN ('backlog', 'in_progress', 'completed')),
  rating          INTEGER CHECK (rating >= 1 AND rating <= 5),
  dna             JSONB,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, google_books_id)
);

-- 5. DNA Önbelleği (paylaşımlı — kullanıcıya özgü değil)
CREATE TABLE IF NOT EXISTS public.dna_profiles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_type  TEXT NOT NULL
              CHECK (media_type IN ('movie', 'series', 'book', 'music')),
  external_id TEXT NOT NULL,
  dna         JSONB NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(media_type, external_id)
);

-- ============================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================

ALTER TABLE public.profiles   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movies     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.series     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dna_profiles ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- movies
DROP POLICY IF EXISTS "movies_select" ON public.movies;
DROP POLICY IF EXISTS "movies_insert" ON public.movies;
DROP POLICY IF EXISTS "movies_update" ON public.movies;
DROP POLICY IF EXISTS "movies_delete" ON public.movies;
CREATE POLICY "movies_select" ON public.movies FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "movies_insert" ON public.movies FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "movies_update" ON public.movies FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "movies_delete" ON public.movies FOR DELETE USING (auth.uid() = user_id);

-- series
DROP POLICY IF EXISTS "series_select" ON public.series;
DROP POLICY IF EXISTS "series_insert" ON public.series;
DROP POLICY IF EXISTS "series_update" ON public.series;
DROP POLICY IF EXISTS "series_delete" ON public.series;
CREATE POLICY "series_select" ON public.series FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "series_insert" ON public.series FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "series_update" ON public.series FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "series_delete" ON public.series FOR DELETE USING (auth.uid() = user_id);

-- books
DROP POLICY IF EXISTS "books_select" ON public.books;
DROP POLICY IF EXISTS "books_insert" ON public.books;
DROP POLICY IF EXISTS "books_update" ON public.books;
DROP POLICY IF EXISTS "books_delete" ON public.books;
CREATE POLICY "books_select" ON public.books FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "books_insert" ON public.books FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "books_update" ON public.books FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "books_delete" ON public.books FOR DELETE USING (auth.uid() = user_id);

-- dna_profiles — herkes okuyabilir, giriş yapmış kullanıcılar yazabilir
DROP POLICY IF EXISTS "dna_select" ON public.dna_profiles;
DROP POLICY IF EXISTS "dna_insert" ON public.dna_profiles;
DROP POLICY IF EXISTS "dna_update" ON public.dna_profiles;
CREATE POLICY "dna_select" ON public.dna_profiles FOR SELECT USING (true);
CREATE POLICY "dna_insert" ON public.dna_profiles FOR INSERT WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY "dna_update" ON public.dna_profiles FOR UPDATE USING (auth.role() = 'authenticated');

-- ============================================================
-- OTOMATIK PROFİL OLUŞTURMA (Yeni üye kaydında)
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, spotify_id, display_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'provider_id',
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- UPDATED_AT OTOMATİK GÜNCELLEME
-- ============================================================

CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER movies_updated_at
  BEFORE UPDATE ON public.movies
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE OR REPLACE TRIGGER series_updated_at
  BEFORE UPDATE ON public.series
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE OR REPLACE TRIGGER books_updated_at
  BEFORE UPDATE ON public.books
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- FAZ 2: FİNANS, VAULT, FOCUS, MÜZİK TABLOLARI
-- ============================================================

-- 6. Kullanıcı Tercihleri (nakit bakiye, limit, kategoriler, dil)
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

-- 13. Müzik Profili (tüm müzik verisi — tek JSONB satırı / kullanıcı)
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
-- RLS — YENİ TABLOLAR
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
-- UPDATED_AT TRİGGERLARI — YENİ TABLOLAR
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
