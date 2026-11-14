-- Run once (Supabase SQL editor). Safe to re-run.
-- Login-only favorites (bus + subway) and the subway station list. Spec: docs/superpowers/specs/2026-11-15-subway-arrivals-design.md §6.

create table if not exists subway_stations (
  name text primary key,          -- 화면에 보이는 이름 ("서울역", "역삼")
  api_name text not null,         -- 도착 API에 넘기는 이름 ("서울", "응암순환(상선)")
  lines text[] not null,          -- 역사마스터 ROUTE 목록 ("2호선", "신분당선")
  realtime boolean not null,      -- 실시간 지원 노선이 하나라도 있으면 true
  geom geography(point, 4326) not null
);
create index if not exists subway_stations_geom_idx on subway_stations using gist (geom);
alter table subway_stations enable row level security;  -- no policies = server only

create table if not exists subway_favorites (
  user_id bigint not null references users(id) on delete cascade,
  name text not null references subway_stations(name),
  alias text check (char_length(alias) <= 12),
  walk_min smallint check (walk_min between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (user_id, name)
);
alter table subway_favorites enable row level security;

create table if not exists bus_favorites (
  user_id bigint not null references users(id) on delete cascade,
  region text not null,
  station_id bigint not null,
  alias text check (char_length(alias) <= 12),
  walk_min smallint check (walk_min between 1 and 30),
  pinned_route bigint,                         -- ★ 내 버스
  created_at timestamptz not null default now(),
  primary key (user_id, region, station_id),
  foreign key (region, station_id) references stations (region, id)
);
alter table bus_favorites enable row level security;
