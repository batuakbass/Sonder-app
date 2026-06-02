-- MDBList birleşik puanı (0-100) — arşiv "MDBList puanı" sıralaması için.
-- backfill-external-ratings doldurur (getMdbMediaInfo.score).
alter table movies add column if not exists mdblist_score numeric;
alter table series add column if not exists mdblist_score numeric;
