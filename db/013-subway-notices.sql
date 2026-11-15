-- Run once (Supabase SQL editor). Safe to re-run.
-- 지하철 지연·무정차 알림 (서울교통공사 지하철알림정보). Plan: docs/superpowers/plans/2026-11-15-subway-delay-alert-plan.md.

create table if not exists subway_notices (
  id text primary key,                -- sha1(title|starts_at|lines), first 16 hex
  lines text[] not null,              -- "2호선" (= LINES[id].name for 1–8호선)
  stn_codes text[] not null,          -- stnSctnCdLst
  updn text not null default '',
  title text not null,
  body text not null default '',
  kind text not null default '',      -- noftSeCd
  nonstop boolean not null default false,
  starts_at timestamptz not null,
  ends_at timestamptz,
  seen_at timestamptz not null default now()
);
create index if not exists subway_notices_starts_idx on subway_notices (starts_at);
alter table subway_notices enable row level security;  -- no policies = server only

-- One push per notice per user; sent_at also caps pushes per day.
create table if not exists subway_notice_sends (
  notice_id text not null references subway_notices(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);
create index if not exists subway_notice_sends_user_idx on subway_notice_sends (user_id, sent_at);
alter table subway_notice_sends enable row level security;

alter table users add column if not exists subway_notice boolean not null default true;  -- 내 정보 "지하철 운행 알림 받기"
