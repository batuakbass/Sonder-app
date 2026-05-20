-- 2026-05 — Anahtar Kelime Merkezli Mimari (Faz 0)
-- item_themes: her film/dizi/kitap/müzik için kalıcı kanonik tag'ler.
-- Tag derivation 3 kanaldan: ai_dna (DNA prompt'unun themes/atmosphere/cinematography çıktısı),
-- tmdb_keyword (TMDB human-tagged keywords -> universalTags eşlemesi),
-- heuristic (symbolicFeatures + DNA eksenleri kombinasyonu).
--
-- dna_profiles üzerindeki GIN index eksikti — fetchDbThematicCandidates'in
-- `contains` query'si sequential scan yapıyordu. Bu migration onu da düzeltir.

-- 1. item_themes ana tablosu ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.item_themes (
  id BIGSERIAL PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('movie', 'series', 'book', 'music')),
  ext_id TEXT NOT NULL,
  canonical_tag TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ai_dna', 'tmdb_keyword', 'heuristic')),
  weight NUMERIC(4, 3) NOT NULL DEFAULT 1.000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope, ext_id, canonical_tag)
);

-- Tag -> film/dizi reverse lookup (en sık sorgu pattern'i: "Melankoli temalı filmleri getir")
CREATE INDEX IF NOT EXISTS idx_item_themes_lookup
  ON public.item_themes (scope, canonical_tag);

-- ext_id -> tag forward lookup (skorlamada batchLoadCanonicalTags için)
CREATE INDEX IF NOT EXISTS idx_item_themes_ext
  ON public.item_themes (scope, ext_id);

-- 2. dna_profiles için EKSİK GIN index (mevcut fetchDbThematicCandidates kritik bağımlılık)
-- jsonb_path_ops daha küçük ve `@>` containment için yeterli — full operator setine gerek yok.
CREATE INDEX IF NOT EXISTS idx_dna_profiles_dna_gin
  ON public.dna_profiles USING gin (dna jsonb_path_ops);

-- dna_profiles için composite lookup (media_type + external_id) — şu an unique constraint dışında index yok
CREATE INDEX IF NOT EXISTS idx_dna_profiles_media_ext
  ON public.dna_profiles (media_type, external_id);

-- 3. RLS — person_signatures pattern'ini takip eder (herkes okur, service_role yazar)
ALTER TABLE public.item_themes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anyone read item themes" ON public.item_themes;
CREATE POLICY "anyone read item themes" ON public.item_themes
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "service role write item themes" ON public.item_themes;
CREATE POLICY "service role write item themes" ON public.item_themes
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated kullanıcılar da yazabilir (analyze-dna route user JWT'siyle çalışıyor)
DROP POLICY IF EXISTS "authenticated write item themes" ON public.item_themes;
CREATE POLICY "authenticated write item themes" ON public.item_themes
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated update item themes" ON public.item_themes;
CREATE POLICY "authenticated update item themes" ON public.item_themes
  FOR UPDATE USING (auth.role() = 'authenticated');

-- 4. updated_at otomatik tetikleyici (mevcut convention'a uygun)
CREATE OR REPLACE FUNCTION update_item_themes_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_item_themes_updated_at ON public.item_themes;
CREATE TRIGGER trg_item_themes_updated_at
  BEFORE UPDATE ON public.item_themes
  FOR EACH ROW EXECUTE FUNCTION update_item_themes_updated_at();

-- 5. (Opsiyonel rollback notu)
-- DROP TABLE IF EXISTS public.item_themes CASCADE;
-- DROP INDEX IF EXISTS idx_dna_profiles_dna_gin;
-- DROP INDEX IF EXISTS idx_dna_profiles_media_ext;
