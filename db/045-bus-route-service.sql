-- 길찾기 2단계: each bus route's headway (minutes) and first/last bus ("HHMM", KST), filled by scripts/import-bus-routes.ts.
-- The transfer search waits half a headway and skips routes not running now (night N buses, rush-hour-only P buses). Re-runnable.
alter table bus_routes add column if not exists term_min smallint, add column if not exists first_tm text, add column if not exists last_tm text;
