-- Run once (Supabase SQL editor or psql). Safe to re-run. Then 002-regions.sql, 003-push.sql, 004-supabase.sql.
create extension if not exists postgis;

create table if not exists users (
  id bigserial primary key,
  kakao_id bigint unique not null,
  nickname text,
  access_token_enc text not null,
  refresh_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  kakao_status text not null default 'ok',   -- 'ok' | 'reauth'
  created_at timestamptz not null default now()
);

create table if not exists stations (
  id bigint primary key,                       -- 경기도 stationId (TAGO nodeid minus 'GGB')
  name text not null,
  mobile_no text,
  geom geography(point, 4326) not null
);
create index if not exists stations_geom_idx on stations using gist (geom);
create index if not exists stations_name_idx on stations (name text_pattern_ops);

create table if not exists alerts (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  station_id bigint not null references stations(id),
  station_name text not null,
  route_id bigint not null,
  route_name text not null,
  sta_order int not null,
  threshold smallint not null check (threshold between 3 and 10),
  days smallint not null check (days between 1 and 127),   -- 월=1 화=2 수=4 목=8 금=16 토=32 일=64
  start_time time not null,
  end_time time not null,
  active boolean not null default true,
  last_notified_on date,                       -- KST
  check (start_time < end_time)
);
create index if not exists alerts_user_idx on alerts (user_id);

create table if not exists station_polls (
  station_id bigint primary key,
  next_check_at timestamptz not null
);

create table if not exists api_usage (
  day date not null,                           -- KST
  api text not null,
  calls int not null default 0,
  primary key (day, api)
);
