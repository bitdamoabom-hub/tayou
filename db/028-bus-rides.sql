-- 버스 하차 알림: the bus I'm on (plate) → one push near my stop. One ride per user, shared with subway_rides (starting one deletes
-- the other); the row is deleted when it fires, is cancelled, loses the bus or expires. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-19-alerts-hub-and-bus-ride.md §3. Seqs are the route's stop order (bus_route_stops.seq).
create table if not exists bus_rides (
  user_id bigint primary key references users(id) on delete cascade,
  route_id bigint not null,
  route_name text not null,
  plate text not null,
  board_seq smallint not null,
  dest_seq smallint not null check (dest_seq > board_seq),
  dest_name text not null,
  dest_station bigint not null,      -- the push opens /bus at this stop: where my bus is, counting down to it
  before smallint not null check (before in (0, 1, 2)),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),   -- last time the Worker saw the plate in the position feed
  expires_at timestamptz not null default now() + interval '3 hours'
);
alter table bus_rides enable row level security;  -- no policies = server only
