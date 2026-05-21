-- 2026-05-21: user_person_affinity tablosuna `scope` kolonu ekle.
--
-- Sebep: Profil sayfasında Movies tab'i ve Series tab'i aynı yönetmen/oyuncu listesini
-- gösteriyor çünkü affinity tablosunda scope ayrımı yok. Tüm director/actor satırları
-- movies tablosundan üretiliyor. Scope ekleyince:
--   - Movies tab → scope='movies' filtreleyebilir
--   - Series tab → scope='series' filtreleyebilir (series tablosundan ayrı recompute)
--   - Cross-domain tab → union + örtüşmeyi hesaplayabilir
--
-- Mevcut tüm satırlar movie-türevli olduğu için default 'movies' ile dolduruluyor.

ALTER TABLE user_person_affinity
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'movies';

-- Primary key'i değiştir → scope da dahil olsun.
DO $$
BEGIN
  BEGIN
    ALTER TABLE user_person_affinity DROP CONSTRAINT IF EXISTS user_person_affinity_pkey;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PK drop atlandı: %', SQLERRM;
  END;
END $$;

ALTER TABLE user_person_affinity
  ADD CONSTRAINT user_person_affinity_pkey
  PRIMARY KEY (user_id, person_type, scope, ext_id);

-- Mevcut user_id+person_type indeksi affinity sıralamak için kullanılıyor;
-- yanına scope dahil ikincil bir indeks ekle.
CREATE INDEX IF NOT EXISTS idx_upa_user_scope_type
  ON user_person_affinity (user_id, scope, person_type, affinity_score DESC);

-- Check constraint — sadece tanımlı scope'lar (genişletilebilir)
DO $$
BEGIN
  BEGIN
    ALTER TABLE user_person_affinity
      ADD CONSTRAINT user_person_affinity_scope_check
      CHECK (scope IN ('movies', 'series', 'music'));
  EXCEPTION WHEN duplicate_object THEN
    -- zaten varsa atla
    NULL;
  WHEN OTHERS THEN
    RAISE NOTICE 'scope check constraint atlandı: %', SQLERRM;
  END;
END $$;
