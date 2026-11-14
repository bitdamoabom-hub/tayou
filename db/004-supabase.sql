-- Supabase: run after schema.sql, 002-regions.sql and 003-push.sql (PostGIS goes to the `extensions` schema first).
-- The app connects as `postgres`, which bypasses RLS. RLS with no policies keeps every table closed to the
-- public Data API (anyone holding the publishable key).
alter table users enable row level security;
alter table stations enable row level security;
alter table alerts enable row level security;
alter table station_polls enable row level security;
alter table api_usage enable row level security;
alter table push_subscriptions enable row level security;
