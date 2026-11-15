-- Run once (Supabase SQL editor). Safe to re-run.
-- 빠른 하차: the car-door nearest each lift / escalator / stairs. Filled by npm run import-fast-exits. Spec §6, §7.
create table if not exists fast_exits (
  name text not null references subway_stations(name) on delete cascade,
  line text not null,                 -- "2호선" (= LINES[id].name for lines 1–8)
  toward text not null,               -- 방면 ("역삼") = the realtime heading
  facility text not null check (facility in ('엘리베이터', '에스컬레이터', '계단')),
  car smallint not null,
  door smallint not null
);
create index if not exists fast_exits_name_idx on fast_exits (name);
alter table fast_exits enable row level security;
