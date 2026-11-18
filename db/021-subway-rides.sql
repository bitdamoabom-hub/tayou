-- 하차 알림: the train I'm on → one push near my destination. One ride per user (riding one train at a time); the row is
-- deleted when it fires, is cancelled, loses the train or expires. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-17-subway-ride-alert.md. Station columns are real-time statnIds (lib/subway-graph.json).
create table if not exists subway_rides (
  user_id bigint primary key references users(id) on delete cascade,
  line_id text not null,
  updn text not null check (updn in ('상행', '하행', '내선', '외선')),
  train_no text not null check (train_no ~ '^[A-Za-z0-9]{1,12}$'),
  board text not null,
  dest text not null,
  trigger text not null,             -- the stop whose arrival sends the push
  dest_name text not null,
  before smallint not null check (before in (0, 1, 2)),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),   -- last time the Worker saw the train in the position feed
  expires_at timestamptz not null default now() + interval '3 hours'
);
alter table subway_rides enable row level security;  -- no policies = server only
