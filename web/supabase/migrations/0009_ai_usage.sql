-- FAZ 2.12 — Per-user AI çağrı kotası (günlük)
-- Her callGemini öncesi atomic increment + cap check.
-- Default: kullanıcı başına 50 çağrı/gün.

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id UUID NOT NULL,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  call_count INT NOT NULL DEFAULT 0,
  last_call_at TIMESTAMP WITH TIME ZONE,
  PRIMARY KEY (user_id, date)
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_date ON ai_usage (date);

ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own usage" ON ai_usage;
CREATE POLICY "users read own usage" ON ai_usage
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "service role full access" ON ai_usage;
CREATE POLICY "service role full access" ON ai_usage
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Atomic increment fonksiyonu (race-safe)
CREATE OR REPLACE FUNCTION increment_ai_usage(p_user_id UUID)
RETURNS INT AS $$
  INSERT INTO ai_usage (user_id, date, call_count, last_call_at)
  VALUES (p_user_id, CURRENT_DATE, 1, now())
  ON CONFLICT (user_id, date) DO UPDATE
    SET call_count = ai_usage.call_count + 1,
        last_call_at = now()
  RETURNING call_count;
$$ LANGUAGE sql;
