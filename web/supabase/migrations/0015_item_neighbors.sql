-- FAZ 5.2 — Item-item collaborative filtering (precomputed neighbors)
-- MovieLens 100K + diger dataset'lerden offline ETL ile doldurulur.
-- Online lookup: hizli O(1) — user history'deki her item icin top-50 neighbor.

CREATE TABLE IF NOT EXISTS item_neighbors (
  scope TEXT NOT NULL,           -- 'movie' | 'series' | 'music' | 'book'
  item_ext_id TEXT NOT NULL,     -- ana item (TMDB ID, Spotify ID, vb.)
  neighbors JSONB NOT NULL,      -- [{ext_id: string, score: number}] top-50
  source TEXT NOT NULL,          -- 'movielens-100k' | 'cooccurrence' | 'embedding'
  computed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, item_ext_id, source)
);

CREATE INDEX IF NOT EXISTS idx_item_neighbors_lookup
  ON item_neighbors (scope, item_ext_id);

ALTER TABLE item_neighbors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anyone read item neighbors" ON item_neighbors;
CREATE POLICY "anyone read item neighbors" ON item_neighbors
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "service role full" ON item_neighbors;
CREATE POLICY "service role full" ON item_neighbors
  FOR ALL TO service_role USING (true) WITH CHECK (true);
