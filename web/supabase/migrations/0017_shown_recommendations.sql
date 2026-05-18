CREATE TABLE IF NOT EXISTS shown_recommendations (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  scope TEXT NOT NULL,                    -- 'movies'|'series'|'music'
  ext_id TEXT NOT NULL,                   -- tmdb_id veya spotify_track_id
  source TEXT,                            -- 'ai'|'tmdb-recs'|'tmdb-similar'|'trakt-related'|'discover-keywords'|'lastfm'
  shown_at TIMESTAMPTZ DEFAULT NOW(),
  user_clicked BOOLEAN DEFAULT FALSE,
  user_dismissed BOOLEAN DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_shown_user_scope_shown
  ON shown_recommendations(user_id, scope, shown_at DESC);
CREATE INDEX IF NOT EXISTS idx_shown_ext_id
  ON shown_recommendations(ext_id);
CREATE INDEX IF NOT EXISTS idx_shown_user_action
  ON shown_recommendations(user_id, scope, user_clicked, user_dismissed)
  WHERE user_clicked = TRUE OR user_dismissed = TRUE;

-- TTL cleanup için helper view (30+ gün eski kayıtları temizle - cron'dan çağrılır)
CREATE OR REPLACE FUNCTION cleanup_old_shown_recommendations() RETURNS void AS $$
BEGIN
  DELETE FROM shown_recommendations WHERE shown_at < NOW() - INTERVAL '60 days';
END;
$$ LANGUAGE plpgsql;
