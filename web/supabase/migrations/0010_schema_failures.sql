-- FAZ 2.11 — External API şema kayması telemetri
-- Aynı source 24 saatte 5+ fail → otomatik devre dışı bırakma sinyali.

CREATE TABLE IF NOT EXISTS schema_failures (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,         -- 'tmdb', 'spotify', 'gemini-dna', etc
  endpoint TEXT,                 -- '/movie/{id}' or 'analyze-dna'
  error_message TEXT NOT NULL,
  raw_sample JSONB,              -- ham response sample (debug için, ilk 500 char)
  occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_schema_failures_source_time
  ON schema_failures (source, occurred_at DESC);

ALTER TABLE schema_failures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service role full access" ON schema_failures;
CREATE POLICY "service role full access" ON schema_failures
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Source'un son 24 saatteki fail sayısını döner
CREATE OR REPLACE FUNCTION schema_failure_count_24h(p_source TEXT)
RETURNS INT AS $$
  SELECT COUNT(*)::INT
  FROM schema_failures
  WHERE source = p_source
    AND occurred_at > now() - interval '24 hours';
$$ LANGUAGE sql STABLE;
