-- 출퇴근 루틴: in these days + time window the home header shows this favorite. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-18-commute-routine.md. Overlaps and the per-plan count are checked in app/api/routines.
create table if not exists routines (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 10),
  days smallint not null check (days between 1 and 127),   -- bit i = 월..일, like alerts
  start_time time not null,
  end_time time not null,
  skip_holidays boolean not null default true,
  kind text not null check (kind in ('bus', 'subway')),
  target text not null check (char_length(target) between 1 and 40), -- the favorite: bus 'region:id', subway station name
  created_at timestamptz not null default now(),
  check (start_time < end_time)
);
create index if not exists routines_user_idx on routines (user_id);
alter table routines enable row level security;  -- no policies = server only
