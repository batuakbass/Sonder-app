-- FAZ 2.5 — DNA cache: bir kez analiz edilmiş film/dizi bir daha analiz edilmez
-- Hash key: (scope, ext_id, prompt_version)

CREATE TABLE IF NOT EXISTS dna_cache (
  scope TEXT NOT NULL,           -- 'movie' | 'series' | 'music' | 'book'
  ext_id TEXT NOT NULL,          -- tmdb_id, spotify_id, etc as text
  prompt_version TEXT NOT NULL,  -- "dna-v2-2026-05" etc — bumping invalidates cache
  dna JSONB NOT NULL,
  computed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, ext_id, prompt_version)
);

CREATE INDEX IF NOT EXISTS idx_dna_cache_scope_ext
  ON dna_cache (scope, ext_id);

ALTER TABLE dna_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service role full access" ON dna_cache;
CREATE POLICY "service role full access" ON dna_cache
  FOR ALL TO service_role USING (true) WITH CHECK (true);
