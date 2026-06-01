-- FAZ D — Küratör/tema listeleri.
-- MDBList/Trakt/TMDB/editöryel kaynaklı "insan seçkisi" listeler. Keşfet algoritmasından
-- bağımsız: her liste bir başlık (tema), altında küratörün seçtiği filmler/diziler.

create table if not exists curated_lists (
  id uuid primary key default gen_random_uuid(),
  source text not null,                 -- 'mdblist' | 'trakt' | 'tmdb' | 'editorial'
  source_ref text not null,             -- dış liste id/slug
  scope text not null,                  -- 'movies' | 'series'
  title text not null,                  -- başlık (kullanıcının gördüğü tema adı)
  theme text,                           -- opsiyonel üst gruplama (ör. "Aile", "Anlatım")
  description text,
  curator text,                         -- liste sahibi/küratör adı
  item_count int not null default 0,
  likes int not null default 0,
  sort_order int not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (source, source_ref, scope)
);

create table if not exists curated_list_items (
  list_id uuid not null references curated_lists(id) on delete cascade,
  tmdb_id int not null,
  media_type text not null,             -- 'movie' | 'series'
  position int not null default 0,
  title text,
  poster_url text,
  year text,
  primary key (list_id, tmdb_id)
);

create index if not exists idx_curated_lists_scope on curated_lists (scope, active, sort_order);
create index if not exists idx_curated_lists_theme on curated_lists (scope, theme);
create index if not exists idx_curated_list_items_list on curated_list_items (list_id, position);
