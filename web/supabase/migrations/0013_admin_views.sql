-- ─── FAZ 6: Admin View'ları ──────────────────────────────────────────────────
-- recommendation_events tablosu paralel oluşturuluyor (0012).
-- IF EXISTS guard ile tablo yoksa view oluşturma atlanır; hata vermez.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'recommendation_events'
  ) THEN
    -- ─── Metrik özeti: kaynak × aksiyon × variant × sayım ───────────────────
    EXECUTE $V$
      CREATE OR REPLACE VIEW admin_recommendation_metrics AS
      SELECT
        source,
        action,
        variant,
        COUNT(*)                  AS cnt,
        COUNT(DISTINCT user_id)   AS users
      FROM recommendation_events
      WHERE occurred_at > now() - interval '7 days'
      GROUP BY source, action, variant
    $V$;

    -- ─── Variant dönüşüm oranı (shown → loved | saved) ─────────────────────
    EXECUTE $V$
      CREATE OR REPLACE VIEW admin_variant_conversion AS
      WITH shown AS (
        SELECT variant, user_id, ext_id, scope
        FROM recommendation_events
        WHERE action = 'shown'
          AND occurred_at > now() - interval '14 days'
      ),
      converted AS (
        SELECT variant, user_id, ext_id, scope
        FROM recommendation_events
        WHERE action IN ('loved', 'saved')
          AND occurred_at > now() - interval '14 days'
      )
      SELECT
        s.variant,
        COUNT(c.variant)::float / NULLIF(COUNT(s.*)::float, 0) AS conv_rate,
        COUNT(s.*)                                               AS shown_count
      FROM shown s
      LEFT JOIN converted c USING (variant, user_id, ext_id, scope)
      GROUP BY s.variant
    $V$;

  END IF;
END $$;

-- ─── DNA Kalite Özeti (her zaman çalışır — dna_profiles mevcut) ──────────────
CREATE OR REPLACE VIEW admin_dna_quality AS
SELECT
  media_type,
  AVG((dna->>'pacing')::float)     AS avg_pacing,
  AVG((dna->>'mood')::float)       AS avg_mood,
  AVG((dna->>'complexity')::float) AS avg_complexity,
  AVG((dna->>'visuality')::float)  AS avg_visuality,
  COUNT(*)                          AS sample_count
FROM dna_profiles
WHERE dna IS NOT NULL
GROUP BY media_type;
