-- Which way buses leave each stop (scripts/import-stop-headings.ts): the map's direction arrow and "○○ 방면".
alter table stations add column if not exists heading smallint;  -- degrees, 0 = north, clockwise; null = unknown
alter table stations add column if not exists toward text;       -- next stop's name on most routes
