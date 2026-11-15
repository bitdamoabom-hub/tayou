-- Run once (Supabase SQL editor). Safe to re-run.
-- Favorite order (홈 즐겨찾기 줄, 버스·지하철 즐겨찾기 칩). null = not moved yet → after the ordered ones, oldest first.

alter table bus_favorites add column if not exists sort smallint;
alter table subway_favorites add column if not exists sort smallint;
