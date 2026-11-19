-- 길 위 이야기 (커뮤니티 2단계): posts and comments on a stop or station, 닉네임, 도움됐어요, 차단, 쓰기 정지. No pushes. Safe to re-run.
-- Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3, §4, §5, §9. Categories and limits: lib/community.ts.
alter table users add column if not exists handle text unique;          -- 닉네임 ("파란버스 4821"); never the Google name or email
alter table users add column if not exists banned_at timestamptz;       -- 쓰기 정지 (operator)

create table if not exists posts (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  place text not null,                              -- bus_stop:<region>:<id> | subway_station:<name>; no GPS is stored
  place_name text not null,
  category text not null check (category in ('question', 'lost', 'safety', 'news', 'food')),
  body text not null check (char_length(body) between 1 and 500),
  route_name text check (char_length(route_name) <= 20),   -- 분실물: 노선·호선
  happened_at text check (happened_at ~ '^\d{2}:\d{2}$'),  -- 분실물: 대략 시각
  walk_min smallint check (walk_min between 0 and 60),     -- 맛집·카페: 정류장에서 걸어서
  helpful_count int not null default 0,
  comment_count int not null default 0,
  hidden boolean not null default false,            -- 3 flags from different users, or an operator
  created_at timestamptz not null default now()
);
create index if not exists posts_place_time on posts (place, created_at desc);
create index if not exists posts_time on posts (created_at desc);
create index if not exists posts_user_time on posts (user_id, created_at desc);

create table if not exists comments (
  id bigserial primary key,
  post_id bigint not null references posts(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists comments_post_time on comments (post_id, created_at);
create index if not exists comments_user_time on comments (user_id, created_at desc);

create table if not exists helpful (                 -- 도움됐어요 (no dislikes)
  post_id bigint not null references posts(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  primary key (post_id, user_id)
);

create table if not exists blocks (                  -- my screens hide this person's posts and comments
  user_id bigint not null references users(id) on delete cascade,
  blocked_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);

alter table posts enable row level security;         -- no policies = server only
alter table comments enable row level security;
alter table helpful enable row level security;
alter table blocks enable row level security;
