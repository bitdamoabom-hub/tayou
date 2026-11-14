-- v2 alerts (spec 2026-11-14-v2-features-design.md). Additive only: safe to run before the new code deploys. Re-runnable.
alter table alerts add column if not exists lead_min smallint check (lead_min between 1 and 30);   -- "걸어서 N분": time instead of stops
alter table alerts add column if not exists min_seats smallint check (min_seats between 1 and 60); -- skip buses with fewer seats
alter table alerts add column if not exists skip_holidays boolean not null default true;
alter table alerts add column if not exists kind text not null default 'arrival' check (kind in ('arrival', 'last'));
alter table alerts add column if not exists skip_plate text;                                        -- "놓쳤어요": ignore this bus

alter table users add column if not exists paused_until date;                                       -- 휴가 모드 (KST, inclusive)
alter table users add column if not exists firebase_uid text unique;
alter table users add column if not exists email text;
-- Google users have no Kakao tokens: relax these until 007 drops them.
alter table users alter column kakao_id drop not null, alter column access_token_enc drop not null, alter column refresh_token_enc drop not null,
  alter column access_expires_at drop not null, alter column refresh_expires_at drop not null;

-- 경기도 노선의 기점 막차 출발시각, refreshed once a day by the Worker.
create table if not exists route_last (
  route_id bigint primary key,
  up_last text,          -- 'HH:MM' 기점→종점
  down_last text,        -- 'HH:MM' 종점→기점
  fetched_on date not null
);
alter table route_last enable row level security;
