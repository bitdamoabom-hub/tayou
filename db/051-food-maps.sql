-- 맛집 1단계 (spec docs/superpowers/specs/2026-12-02-hidden-gems-pivot-design.md §7): anyone logged in registers shops
-- (kakao place id = same shop), unverified until 2 other people back it, one map per user with a visibility, and 인정/안 맞음
-- judgments. Old food_votes columns (keywords, situation, value_feel) and food_tips stay until the 교통 기능 정리 step. Safe to re-run.

alter table food_picks add column if not exists kakao_place_id text;
alter table food_picks add column if not exists created_by bigint references users(id) on delete set null;
alter table food_picks add column if not exists verified boolean not null default false;
create unique index if not exists food_picks_kakao on food_picks (kakao_place_id) where kakao_place_id is not null;
create index if not exists food_picks_creator_time on food_picks (created_by, created_at desc) where created_by is not null;
-- Legacy picks (주인장 픽, no creator) count as verified.
update food_picks set verified = true where created_by is null and not verified;

alter table food_votes add column if not exists needs text[] not null default '{}';
alter table food_votes add column if not exists verdict text;
alter table food_votes add column if not exists menu text;
do $$ begin
  alter table food_votes add constraint food_votes_verdict_chk check (verdict is null or verdict in ('again', 'once', 'no'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table food_votes add constraint food_votes_menu_chk check (menu is null or char_length(menu) <= 60);
exception when duplicate_object then null; end $$;
-- Existing +1 recommendations become 또 갈래요, with needs carried over from the old keyword / value polls.
update food_votes set
  verdict = 'again',
  needs = array(select distinct n from unnest(
    array_cat(
      array(select k from unnest(keywords) k where k in ('value', 'owner')),
      case value_feel when 'great' then array['value'] when 'special' then array['worth'] else array[]::text[] end
    )) n)
where verdict is null;

create table if not exists food_maps (
  user_id bigint primary key references users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 30),
  visibility text not null default 'private' check (visibility in ('private', 'link', 'public')),
  share_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists food_maps_public on food_maps (visibility) where visibility = 'public';

create table if not exists food_judgments (
  pick_id bigint not null references food_picks(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  verdict text not null check (verdict in ('agree', 'nope')),
  created_at timestamptz not null default now(),
  primary key (pick_id, user_id)
);
create index if not exists food_judgments_user_time on food_judgments (user_id, created_at desc);

alter table food_maps enable row level security;
alter table food_judgments enable row level security;
