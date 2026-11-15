-- Run once (Supabase SQL editor). Safe to re-run.
-- Subway alerts (last train, arrival). Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §7.

-- Timetable station code per (station, timetable line). Filled by npm run import-subway-stations.
create table if not exists subway_lines (
  name text not null references subway_stations(name) on delete cascade,
  line text not null,                 -- LINE_NUM ("02호선", "신분당선") = LINES[id].tt
  station_cd text not null,
  primary key (name, line)
);
alter table subway_lines enable row level security;

-- Last train per timetable; last_time null = no timetable (cached too, so it isn't fetched again for 7 days).
create table if not exists subway_last (
  station_cd text not null,
  week_tag smallint not null check (week_tag between 1 and 3),
  inout_tag smallint not null check (inout_tag between 1 and 2),
  last_time text,                     -- "23:52:00", after midnight "24:20:00"
  dest text,
  fetched_on date not null,
  primary key (station_cd, week_tag, inout_tag)
);
alter table subway_last enable row level security;

create table if not exists subway_alerts (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  name text not null references subway_stations(name),
  line_id text not null,              -- realtime subwayId ("1002")
  updn text not null check (updn in ('상행', '하행', '내선', '외선')),
  heading text not null,
  kind text not null check (kind in ('arrival', 'last')),
  threshold smallint check (threshold between 2 and 8), -- keep in sync with SUBWAY_MIN_STOPS/MAX_STOPS
  lead_min smallint check (lead_min between 1 and 30),
  days smallint not null check (days between 1 and 127),
  start_time time,
  end_time time,
  active boolean not null default true,
  last_notified_on date,              -- service day (KST − 4h)
  skip_holidays boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind = 'last' or (start_time is not null and end_time is not null and start_time < end_time and (threshold is not null or lead_min is not null)))
);
create index if not exists subway_alerts_user_idx on subway_alerts (user_id);
alter table subway_alerts enable row level security;

-- Next time the Worker asks the realtime API for a station (arrival alerts).
create table if not exists subway_polls (
  name text primary key references subway_stations(name) on delete cascade,
  next_check_at timestamptz not null
);
alter table subway_polls enable row level security;
