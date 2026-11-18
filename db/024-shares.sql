-- 내 이동 공유: /s/<token> shows anyone my bus or train heading to where I get off, without login. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-18-share-trip.md. The page gets only label, destination and progress — never the user or full plate.
create table if not exists shares (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{22}$'),   -- 16 random bytes, base64url
  user_id bigint not null references users(id) on delete cascade,
  kind text not null check (kind in ('bus', 'subway')),
  label text not null check (char_length(label) between 1 and 20), -- "11-5번" / "2호선"
  dest_name text not null check (char_length(dest_name) between 1 and 40),
  route_id text, plate text, dest_seq int,                          -- bus
  line_id text, updn text, train_no text, dest text,                -- subway (dest = statnId, lib/subway-graph.json)
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 hours',
  ended_at timestamptz,
  check ((kind = 'bus' and route_id is not null and plate is not null and dest_seq is not null)
      or (kind = 'subway' and line_id is not null and updn is not null and train_no is not null and dest is not null))
);
create index if not exists shares_user_idx on shares (user_id, created_at);
alter table shares enable row level security;  -- no policies = server only
