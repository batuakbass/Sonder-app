-- TASK 0: Genre kolonu migration
-- Movies ve series tablolarına genres JSONB kolonu ekler.
-- Bu migration T2/T3/T4/T8/T9/T10'un ön koşuludur.
-- Supabase Dashboard > SQL Editor'da çalıştırılmalıdır.

-- Movies tablosuna genres kolonu ekle
ALTER TABLE movies ADD COLUMN IF NOT EXISTS genres jsonb DEFAULT '[]'::jsonb;

-- Series tablosuna genres kolonu ekle
ALTER TABLE series ADD COLUMN IF NOT EXISTS genres jsonb DEFAULT '[]'::jsonb;

-- Index: genre bazlı sorgular için GIN index
CREATE INDEX IF NOT EXISTS idx_movies_genres ON movies USING GIN (genres);
CREATE INDEX IF NOT EXISTS idx_series_genres ON series USING GIN (genres);

-- Yorum: Bu migration sonrası:
-- 1. Mevcut satırlar için backfill Inngest job çalıştırılmalı (backfillGenres.ts)
-- 2. addMovie/importMovies fonksiyonlarında TMDB'den gelen genre_ids kaydedilmeli
-- 3. MovieItem/SeriesItem interface'lerine genres?: number[] eklenmeli
