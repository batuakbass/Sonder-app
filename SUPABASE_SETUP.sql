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
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- movies
CREATE POLICY "movies_select" ON public.movies FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "movies_insert" ON public.movies FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "movies_update" ON public.movies FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "movies_delete" ON public.movies FOR DELETE USING (auth.uid() = user_id);

-- series
CREATE POLICY "series_select" ON public.series FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "series_insert" ON public.series FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "series_update" ON public.series FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "series_delete" ON public.series FOR DELETE USING (auth.uid() = user_id);

-- books
CREATE POLICY "books_select" ON public.books FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "books_insert" ON public.books FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "books_update" ON public.books FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "books_delete" ON public.books FOR DELETE USING (auth.uid() = user_id);

-- dna_profiles — herkes okuyabilir, giriş yapmış kullanıcılar yazabilir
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
