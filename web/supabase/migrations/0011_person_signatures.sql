-- FAZ 3 — Person-Level Signatures
-- Yönetmen / sanatçı / yazar / oyuncu DNA imzaları.
-- Embedding pgvector ile (FAZ 5 entegrasyonu için).

CREATE TABLE IF NOT EXISTS person_signatures (
  person_type TEXT NOT NULL,        -- 'director' | 'artist' | 'author' | 'actor'
  ext_id TEXT NOT NULL,             -- tmdb_person_id | mb_artist_id | google_books_author
  name TEXT NOT NULL,
  signature JSONB NOT NULL,         -- DNA ortalaması (pacing, mood, complexity, ...) + dominant tags
  works JSONB DEFAULT '[]'::jsonb,  -- [{id, title, weight}] kullanıcının izlediği eserleri
  influences JSONB DEFAULT '[]'::jsonb, -- [{ext_id, score, type: 'influenced_by' | 'collaborated' | 'member_of'}]
  embedding vector(768),            -- FAZ 5'te doldurulur
  source_count INT NOT NULL DEFAULT 0, -- kaç eser ile hesaplandı
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (person_type, ext_id)
);

CREATE INDEX IF NOT EXISTS idx_person_sig_type ON person_signatures (person_type);
CREATE INDEX IF NOT EXISTS idx_person_sig_name ON person_signatures (name);

-- Embedding HNSW indeks (pgvector extension migration 0007'de etkin)
-- HNSW pgvector 0.5+ gerekir; eski versiyonlarda veya partial WHERE
-- desteklenmediği durumlarda sessizce atla. Tablo + RLS her durumda kurulsun.
DO $$
BEGIN
  BEGIN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_person_sig_embedding
             ON person_signatures USING hnsw (embedding vector_cosine_ops)
             WHERE embedding IS NOT NULL';
  EXCEPTION WHEN OTHERS THEN
    -- Fallback 1: WHERE clause olmadan dene
    BEGIN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_person_sig_embedding
               ON person_signatures USING hnsw (embedding vector_cosine_ops)';
    EXCEPTION WHEN OTHERS THEN
      -- HNSW yok ya da hata — sessizce atla, indekssiz çalışır
      RAISE NOTICE 'HNSW indeks atlandı: %', SQLERRM;
    END;
  END;
END $$;

ALTER TABLE person_signatures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anyone read person sigs" ON person_signatures;
CREATE POLICY "anyone read person sigs" ON person_signatures
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "service role write" ON person_signatures;
CREATE POLICY "service role write" ON person_signatures
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Kullanıcı person affinity'leri — kullanıcının her person ile etkileşim skoru
CREATE TABLE IF NOT EXISTS user_person_affinity (
  user_id UUID NOT NULL,
  person_type TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  affinity_score REAL NOT NULL,     -- sum(rating × engagement) / count
  interaction_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, person_type, ext_id)
);

CREATE INDEX IF NOT EXISTS idx_upa_user_type ON user_person_affinity (user_id, person_type, affinity_score DESC);

ALTER TABLE user_person_affinity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "users read own affinity" ON user_person_affinity;
CREATE POLICY "users read own affinity" ON user_person_affinity
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "service role full" ON user_person_affinity;
CREATE POLICY "service role full" ON user_person_affinity
  FOR ALL TO service_role USING (true) WITH CHECK (true);
