-- 길 위 제보 (커뮤니티 1단계): short-lived, anonymous reports about a stop or station. No pushes. Safe to re-run.
-- Spec: docs/superpowers/specs/2026-11-19-community-plan.md §2, §5, §9. Kinds and lifetimes: lib/community.ts.
-- place = bus_stop:<region>:<id> | subway_station:<name>; target_id = bus route id or <lineId>:<updn> (null = the whole stop).
create table if not exists reports (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,   -- rate limits and abuse only; never shown
  place text not null,
  place_name text not null,
  target_id text,
  target_name text,
  kind text not null,
  car text,
  note text check (char_length(note) <= 60),
  hidden boolean not null default false,          -- 3 flags from different users
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists reports_place_live on reports (place, expires_at);
create index if not exists reports_user_time on reports (user_id, created_at);

create table if not exists report_votes (            -- 저도요
  report_id bigint not null references reports(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  primary key (report_id, user_id)
);

create table if not exists flags (                   -- 신고; target_type 'post' / 'comment' come with 2단계
  target_type text not null check (target_type in ('report', 'post', 'comment')),
  target_id bigint not null,
  user_id bigint not null references users(id) on delete cascade,
  reason text not null check (reason in ('spam', 'abuse', 'privacy', 'false', 'etc')),
  created_at timestamptz not null default now(),
  primary key (target_type, target_id, user_id)
);

alter table reports enable row level security;       -- no policies = server only
alter table report_votes enable row level security;
alter table flags enable row level security;
