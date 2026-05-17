-- ─── Wave 7: DNA Extended Axes, External Ratings, Versioning ──────────────────
-- Idempotent (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS) — ikinci kez koşunca hata vermez.

-- ─── movies tablosu genişletme ────────────────────────────────────────────────
ALTER TABLE movies ADD COLUMN IF NOT EXISTS tmdb_vote_average NUMERIC(3,1);
ALTER TABLE movies ADD COLUMN IF NOT EXISTS imdb_rating NUMERIC(3,1);
ALTER TABLE movies ADD COLUMN IF NOT EXISTS metascore INTEGER;
ALTER TABLE movies ADD COLUMN IF NOT EXISTS genres TEXT[] DEFAULT '{}';
ALTER TABLE movies ADD COLUMN IF NOT EXISTS dna_version SMALLINT DEFAULT 1;

-- ─── series tablosu genişletme ────────────────────────────────────────────────
ALTER TABLE series ADD COLUMN IF NOT EXISTS tmdb_vote_average NUMERIC(3,1);
ALTER TABLE series ADD COLUMN IF NOT EXISTS genres TEXT[] DEFAULT '{}';
ALTER TABLE series ADD COLUMN IF NOT EXISTS dna_version SMALLINT DEFAULT 1;

-- ─── Idempotent backfill progress tracking ────────────────────────────────────
-- id örnek: 'external-ratings:movies', 'dna-v2:movies'
CREATE TABLE IF NOT EXISTS backfill_progress (
  id TEXT PRIMARY KEY,
  total INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  cursor TEXT,                    -- son işlenen tmdb_id veya offset
  status TEXT NOT NULL DEFAULT 'pending',  -- pending|running|success|failed|paused
  error_sample TEXT,
  started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ─── Job status tablosu (Wave 9 profile aggregate ve recompute için) ─────────
CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  kind TEXT NOT NULL,             -- 'profile-aggregate'|'recompute-persons'|'backfill-row'
  status TEXT NOT NULL DEFAULT 'queued',
  payload JSONB,
  result JSONB,
  error TEXT,
  attempts SMALLINT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bg_jobs_user_kind_status ON background_jobs(user_id, kind, status);

-- ─── User profile cache (Wave 9 için hazırlanıyor) ───────────────────────────
CREATE TABLE IF NOT EXISTS user_profile_cache (
  user_id UUID NOT NULL,
  scope TEXT NOT NULL,            -- 'movies'|'series'|'music'|'cross-domain'
  aggregate_dna JSONB,
  radar_axes JSONB,
  top_directors JSONB,
  top_actors JSONB,
  letterboxd_stats JSONB,
  cross_domain_bridges JSONB,
  dominant_tags JSONB,
  taste_statement TEXT,
  taste_statement_at TIMESTAMPTZ,
  computed_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, scope)
);
CREATE INDEX IF NOT EXISTS idx_profile_cache_stale ON user_profile_cache(computed_at);

-- ─── Performance index'leri ───────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_movies_imdb_rating ON movies(imdb_rating DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_movies_genres ON movies USING GIN(genres);
CREATE INDEX IF NOT EXISTS idx_series_genres ON series USING GIN(genres);
CREATE INDEX IF NOT EXISTS idx_movies_user_rating_dna ON movies(user_id, rating)
  WHERE rating >= 6 AND dna IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_series_user_rating_dna ON series(user_id, rating)
  WHERE rating >= 6 AND dna IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_person_affinity_composite
  ON user_person_affinity(user_id, person_type, affinity_score DESC);
