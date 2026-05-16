-- FAZ 2.5 — External API response cache (TMDB, Spotify, Last.fm, etc)
-- Two-layer cache: in-memory LRU (process) + this table (cross-restart)

CREATE TABLE IF NOT EXISTS external_cache (
  source TEXT NOT NULL,
  cache_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (source, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_external_cache_expires
  ON external_cache (expires_at);

-- Optional: scheduled cleanup of expired rows (run nightly via Supabase cron or pg_cron)
-- DELETE FROM external_cache WHERE expires_at < now();

-- Row-level security — public table (anon role can read/write own rows would be more proper,
-- but cache is server-side only, so RLS allows everything via service role).
ALTER TABLE external_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service role full access" ON external_cache;
CREATE POLICY "service role full access" ON external_cache
  FOR ALL TO service_role USING (true) WITH CHECK (true);
