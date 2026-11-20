-- Run once (Supabase SQL editor), with the user's go-ahead, BEFORE deploying the app that writes titles and photos. Safe to re-run.
-- 지도에서 바로 제보: a title on every post, the event location a writer picked on the map (never the user's own location),
-- its address line, when the pin leaves the map, and up to 2 photos (kept in R2 by the tayou-photos Worker; only the key here).
-- Spec: docs/superpowers/specs/2026-11-20-map-report-design.md. Kinds and limits: lib/community.ts (SPOTS, TITLE_MAX, SPOT_MAX).
alter table posts drop constraint if exists posts_category_check;
alter table posts add constraint posts_category_check check (category in
  ('question', 'lost', 'safety', 'news', 'food', 'parking', 'hazard', 'animal', 'found', 'stop_issue'));

alter table posts drop constraint if exists posts_body_check;  -- the title carries a post now: the body may be empty
alter table posts add constraint posts_body_check check (char_length(body) <= 500);

alter table posts add column if not exists title text check (char_length(title) between 1 and 40); -- null on posts before 2026-11-20
alter table posts add column if not exists geom geography(Point, 4326);  -- the event location; null = none (a stop, station or 동)
alter table posts add column if not exists spot text check (char_length(spot) <= 60); -- "서초동 1688-6 앞"
alter table posts add column if not exists ends_at timestamptz;          -- the pin leaves the map; null = stays (old categories)
create index if not exists posts_geom on posts using gist (geom) where geom is not null;

create table if not exists post_photos (
  post_id bigint not null references posts(id) on delete cascade,
  idx smallint not null check (idx between 0 and 1),
  key text not null unique,                          -- <32 hex>.jpg in R2: p/<key> public, held/<key> while hidden
  w smallint not null,
  h smallint not null,
  primary key (post_id, idx)
);
alter table post_photos enable row level security;  -- no policies = server only
