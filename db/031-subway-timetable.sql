-- Run once (Supabase SQL editor). Safe to re-run. Apply before deploying the main app or the Worker: both read it.
-- TAGO timetables of the lines without real-time arrivals (인천1·2, 에버라인, 의정부, 김포골드, 진접), per station and day type,
-- refreshed after 7 days. lib/subway-tago.ts getTagoTt.
create table if not exists subway_tago_tt (
  station_id text not null,           -- TAGO subwayStationId ("MTRICI1124")
  daily text not null check (daily in ('01', '02', '03')), -- 평일, 토요일, 일요일·공휴일
  trains jsonb not null,              -- [{arr, dep, dest, end}] both directions, by departure; after midnight "24:xx"
  fetched_on date not null,
  primary key (station_id, daily)
);
alter table subway_tago_tt enable row level security;
