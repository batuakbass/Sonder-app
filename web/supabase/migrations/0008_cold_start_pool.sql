-- FAZ 2.8 — Cold-Start Öneri Havuzu
-- Sistem son çare olarak buradan döner: yeni kullanıcı, AI/external tamamen down, kütüphane boş.
-- Manuel kürate edilmiş (veya AI ile bir kez üretilip dondurulmuş) "güvenli" item'lar.

CREATE TABLE IF NOT EXISTS cold_start_pool (
  id BIGSERIAL PRIMARY KEY,
  scope TEXT NOT NULL,             -- 'movie' | 'series' | 'music' | 'book'
  ext_id TEXT NOT NULL,            -- tmdb_id, deezer_id, etc as text
  title TEXT NOT NULL,
  metadata JSONB NOT NULL,         -- {posterUrl, year, overview, artist, etc}
  mood_tags TEXT[] DEFAULT '{}',   -- ['melankolik', 'enerjik', ...]
  era TEXT,                        -- 'classic' | 'modern' | 'current'
  curated_by TEXT NOT NULL,        -- 'ai' | 'manual' | 'editor'
  weight INT NOT NULL DEFAULT 1,   -- daha yüksek = daha sık önerilir
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (scope, ext_id)
);

CREATE INDEX IF NOT EXISTS idx_cold_scope_mood ON cold_start_pool USING GIN (mood_tags);
CREATE INDEX IF NOT EXISTS idx_cold_scope ON cold_start_pool (scope);

ALTER TABLE cold_start_pool ENABLE ROW LEVEL SECURITY;

-- Public read OK — bu data hassas değil
DROP POLICY IF EXISTS "anyone read cold start" ON cold_start_pool;
CREATE POLICY "anyone read cold start" ON cold_start_pool
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "service role write" ON cold_start_pool;
CREATE POLICY "service role write" ON cold_start_pool
  FOR ALL TO service_role USING (true) WITH CHECK (true);
