-- Kullanıcının takvimi — yaklaşan içeriklerden eklediği film/diziler.
create table if not exists user_calendar (
  user_id uuid not null,
  tmdb_id int not null,
  media_type text not null,        -- 'movie' | 'series'
  title text,
  poster_url text,
  release_date text,               -- YYYY-MM-DD
  added_at timestamptz not null default now(),
  primary key (user_id, tmdb_id, media_type)
);

create index if not exists idx_user_calendar_user on user_calendar (user_id, release_date);
