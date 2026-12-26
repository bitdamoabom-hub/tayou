-- 돌발정보: which way traffic goes on the accident's carriageway (degrees from north, from its road link), for "오는 길 사고" (lib/city.ts linkHeading).
-- Run before deploying the Worker (it writes the column) and the web (/api/city reads it). Old code ignores it. Re-runnable.
alter table city_incidents add column if not exists heading smallint;
