-- Run once. Safe to re-run.
-- 날씨 보정: the latest 기상청 초단기실황 per grid cell, one row per cell, overwritten every 30 minutes (app/api/weather).
-- Only the cells in lib/weather-cells.json are ever written, so the table stays at a few hundred rows.
create table if not exists weather_cache (
  cell text primary key check (cell ~ '^\d{1,3},\d{1,3}$'),  -- "nx,ny"
  weather jsonb,                                              -- { pty, rn1, t1h }; null until the first good answer
  fetched_at timestamptz not null                             -- last 기상청 call (or claim) for this cell
);
alter table weather_cache enable row level security;  -- no policies = server only
