-- FAZ 5 (revize) — pgvector ile native vector search
-- 100K item × 768-dim için Node.js cosine yerine PostgreSQL HNSW indeks.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS embeddings (
  scope TEXT NOT NULL,                  -- 'movie' | 'series' | 'music' | 'book' | 'person'
  ext_id TEXT NOT NULL,
  embedding vector(768) NOT NULL,
  text_used TEXT,                       -- embedding üretirken kullanılan ham metin (debug)
  model_version TEXT NOT NULL DEFAULT 'text-embedding-004',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, ext_id)
);

-- HNSW indeks: cosine distance ile hızlı kNN sorguları
CREATE INDEX IF NOT EXISTS idx_embeddings_vector
  ON embeddings USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_embeddings_scope ON embeddings (scope);

ALTER TABLE embeddings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service role full access" ON embeddings;
CREATE POLICY "service role full access" ON embeddings
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Kullanıcı centroid'leri için ayrı tablo
CREATE TABLE IF NOT EXISTS user_centroids (
  user_id UUID NOT NULL,
  scope TEXT NOT NULL,
  embedding vector(768) NOT NULL,
  source_count INT NOT NULL DEFAULT 0,  -- kaç item ile hesaplandı
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope)
);

CREATE INDEX IF NOT EXISTS idx_user_centroids_user ON user_centroids (user_id);

ALTER TABLE user_centroids ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "users read own centroid" ON user_centroids;
CREATE POLICY "users read own centroid" ON user_centroids
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "service role full access" ON user_centroids;
CREATE POLICY "service role full access" ON user_centroids
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION search_similar_embeddings(
  query_embedding vector(768),
  search_scope TEXT,
  match_limit INT DEFAULT 50,
  exclude_ext_ids TEXT[] DEFAULT '{}',
  max_distance FLOAT DEFAULT 2.0
)
RETURNS TABLE (
  scope TEXT,
  ext_id TEXT,
  distance FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    e.scope,
    e.ext_id,
    (e.embedding <=> query_embedding)::FLOAT AS distance
  FROM embeddings e
  WHERE e.scope = search_scope
    AND e.ext_id <> ALL(exclude_ext_ids)
    AND (e.embedding <=> query_embedding) <= max_distance
  ORDER BY e.embedding <=> query_embedding
  LIMIT match_limit;
END;
$$;

CREATE OR REPLACE FUNCTION search_similar_embeddings_cross(
  query_embedding vector(768),
  target_scope TEXT,
  match_limit INT DEFAULT 50,
  max_distance FLOAT DEFAULT 2.0
)
RETURNS TABLE (
  scope TEXT,
  ext_id TEXT,
  distance FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    e.scope,
    e.ext_id,
    (e.embedding <=> query_embedding)::FLOAT AS distance
  FROM embeddings e
  WHERE e.scope = target_scope
    AND (e.embedding <=> query_embedding) <= max_distance
  ORDER BY e.embedding <=> query_embedding
  LIMIT match_limit;
END;
$$;
