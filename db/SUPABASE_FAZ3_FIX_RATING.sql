-- ============================================================
-- KOZMOS APP — FAZ 3 FIX
-- Sorun: movies/series/books tablolarındaki rating INTEGER 1-5 idi,
--        ama app 1-10 ondalıklı rating kullanıyor (Letterboxd 8.5 gibi).
--        Bu yüzden Letterboxd import upsert'i sessizce reddediliyordu.
-- Ayrıca user_meta JSONB kolonu yoktu (userReview, userTags, customLists için).
--
-- Çalıştır: Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

-- 1. CHECK constraint'leri kaldır
ALTER TABLE public.movies DROP CONSTRAINT IF EXISTS movies_rating_check;
ALTER TABLE public.series DROP CONSTRAINT IF EXISTS series_rating_check;
ALTER TABLE public.books  DROP CONSTRAINT IF EXISTS books_rating_check;

-- 2. rating: INTEGER → NUMERIC(3,1) (örn: 8.5)
ALTER TABLE public.movies ALTER COLUMN rating TYPE NUMERIC(3,1) USING rating::NUMERIC(3,1);
ALTER TABLE public.series ALTER COLUMN rating TYPE NUMERIC(3,1) USING rating::NUMERIC(3,1);
ALTER TABLE public.books  ALTER COLUMN rating TYPE NUMERIC(3,1) USING rating::NUMERIC(3,1);

-- 3. Yeni CHECK: 0-10 aralığı
ALTER TABLE public.movies ADD CONSTRAINT movies_rating_check CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10));
ALTER TABLE public.series ADD CONSTRAINT series_rating_check CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10));
ALTER TABLE public.books  ADD CONSTRAINT books_rating_check  CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10));

-- 4. user_meta JSONB kolonu ekle (userReview, userTags, customLists)
ALTER TABLE public.movies ADD COLUMN IF NOT EXISTS user_meta JSONB;
ALTER TABLE public.series ADD COLUMN IF NOT EXISTS user_meta JSONB;
ALTER TABLE public.books  ADD COLUMN IF NOT EXISTS user_meta JSONB;
