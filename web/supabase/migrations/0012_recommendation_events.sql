-- FAZ 5.6 + FAZ 6.5 — Implicit feedback / telemetri tablosu.
-- Her öneri etkileşimi (shown/clicked/loved/saved/skipped) burada loglanır.
-- A/B variant alanı sayesinde dashboard sorguları variant başına metrik çeker.

CREATE TABLE IF NOT EXISTS recommendation_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  scope TEXT NOT NULL,              -- 'movie' | 'series' | 'music' | 'book' | 'person'
  ext_id TEXT NOT NULL,             -- tmdbId / spotifyId / mbid / google_books_id
  action TEXT NOT NULL,             -- 'shown' | 'clicked' | 'loved' | 'saved' | 'skipped'
  source TEXT NOT NULL,             -- 'ai' | 'cf' | 'external' | 'cross_domain' | 'bandit' | 'person' | 'cold_start'
  variant TEXT,                     -- 'pure_ai' | 'hybrid_v1' | 'hybrid_full' (FAZ 6.5)
  metadata JSONB,                   -- ek bağlam: { score, mood, sessionId, ... }
  occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rec_events_user_time
  ON recommendation_events (user_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_rec_events_scope_action_time
  ON recommendation_events (scope, action, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_rec_events_variant_action
  ON recommendation_events (variant, action, occurred_at DESC)
  WHERE variant IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rec_events_source
  ON recommendation_events (source, occurred_at DESC);

ALTER TABLE recommendation_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users insert own events" ON recommendation_events;
CREATE POLICY "users insert own events"
  ON recommendation_events
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "users read own events" ON recommendation_events;
CREATE POLICY "users read own events"
  ON recommendation_events
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "service role full access" ON recommendation_events;
CREATE POLICY "service role full access"
  ON recommendation_events
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE recommendation_events IS
  'FAZ 5.6 implicit feedback log. source enum: ai|cf|external|cross_domain|bandit|person|cold_start. variant: A/B test identifier.';
