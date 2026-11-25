-- 서울 실시간 도시데이터(121곳)와 돌발정보(서울 전체). Worker 5분 회차(worker/src/city.ts)가 덮어쓰고, /api/city·동네 near가 읽는다.
-- 설계: docs/superpowers/specs/2026-11-25-seoul-citydata-design.md
create table if not exists city_places (
  code text primary key,            -- POI014
  name text not null,               -- 강남역
  congest text,                     -- 여유|보통|약간 붐빔|붐빔
  ppltn_min int, ppltn_max int,
  ppltn_at timestamptz,             -- PPLTN_TIME (약 30분 늦음)
  fcst jsonb,                       -- [{t, lvl, min, max}] 12개
  road_idx text, road_spd smallint, road_at timestamptz,
  sub_on10 int, sub_off10 int, bus_on10 int, bus_off10 int,  -- 최근 10분 범위의 가운데 값
  stop_n smallint not null default 0, -- 장소 안 버스 정류장 수 (정류장이 여러 장소에 들면 좁은 곳)
  updated_at timestamptz not null default now()
);
-- 정류장·역이 어느 장소에 드는지: 도시데이터 응답의 BUS_STN_STTS·SUB_STTS로 하루 한 번 다시 만든다.
create table if not exists city_place_stops (
  code text not null references city_places on delete cascade,
  kind text not null check (kind in ('bus', 'subway')),
  key text not null,                -- bus: 서울 stId ('121000009'), subway: subway_stations.name ('강남')
  primary key (kind, key, code)
);
create table if not exists city_incidents (
  id text primary key,              -- AccInfo acc_id
  type text not null, dtype text,
  info text not null,
  geom geography(point, 4326) not null,
  started_at timestamptz, clear_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists city_incidents_geom_idx on city_incidents using gist (geom);
alter table city_places enable row level security;
alter table city_place_stops enable row level security;
alter table city_incidents enable row level security;
