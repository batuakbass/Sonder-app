-- 2026-05-31 (Task E + #6): Letterboxd-tarzı 4 favori film + "seni en çok
-- şekillendiren filmler" altyapısı.
--
-- 1) user_favorites — kullanıcının ELLE seçtiği favori eserler (scope başına max 4).
--    Cache'ten BAĞIMSIZ kalmalı (cache recompute'ta silinmesin) → ayrı tablo.
--    Bu 4 eser kullanıcının kişisel "çıpası"dır; film detayında DNA karşılaştırması
--    artık jenerik anchor'lar yerine kullanıcının kendi favorilerine göre yapılır.
--
-- 2) user_profile_cache.shaping_films — profili EN ÇOK şekillendiren eserlerin
--    hesaplı listesi (ağırlık × centroid'den uzaklık). Cache ile birlikte yazılır.

-- ── 1. user_favorites ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_favorites (
  user_id  UUID NOT NULL,
  scope    TEXT NOT NULL CHECK (scope IN ('movies', 'series')),
  position INT  NOT NULL CHECK (position BETWEEN 1 AND 4),
  tmdb_id  INT  NOT NULL,
  title    TEXT,
  added_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, position)
);

CREATE INDEX IF NOT EXISTS idx_user_favorites_user_scope
  ON user_favorites (user_id, scope);

ALTER TABLE user_favorites ENABLE ROW LEVEL SECURITY;

-- Kullanıcı yalnız kendi favorilerini okur/yazar.
DROP POLICY IF EXISTS "users manage own favorites" ON user_favorites;
CREATE POLICY "users manage own favorites" ON user_favorites
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Sunucu (service_role) tam erişim — API route'ları validation + centroid için.
DROP POLICY IF EXISTS "service role favorites" ON user_favorites;
CREATE POLICY "service role favorites" ON user_favorites
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- ── 2. user_profile_cache.shaping_films ──────────────────────────────────────
-- [{ tmdbId, scope, title, rating, shapingScore }] — UI top N gösterir.
ALTER TABLE user_profile_cache
  ADD COLUMN IF NOT EXISTS shaping_films JSONB;
