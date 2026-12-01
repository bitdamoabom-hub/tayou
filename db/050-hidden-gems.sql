-- 타유 숨은 맛집 도감 (Phase 1): DB-backed picks, 1-user-1-vote (+1 tier / keywords / situation / value),
-- user tip submissions with admin 1-click adoption + submitter credit, and wishlist bookmarks. Safe to re-run.

create table if not exists food_picks (
  id bigserial primary key,
  slug text unique,                                    -- legacy static id (p1..p29), nullable for admin-created picks
  name text not null,
  category text not null default '',
  area text not null default 'etc',                    -- namdaemun, gyeongdong, seongsu, hongdae, etc.
  lat double precision not null,
  lng double precision not null,
  address text not null default '',
  phone text not null default '',
  hours text not null default '',
  rating real not null default 0,
  reviews int not null default 0,
  owner_belief text,                                   -- 사장님의 장사 신념 / 마인드 한 문장
  owner_notice text,                                   -- 추후 사장님 5초 한 줄 공지 슬롯
  story text not null default '',                      -- 주인장 취재 스토리
  menus jsonb not null default '[]'::jsonb,            -- string[] (한국어 메뉴 및 가격)
  i18n jsonb,                                          -- optional { en, zh, ja } translations (기존 29곳 보존)
  editor_tags text[] not null default '{}',            -- 초기 에디터 키워드 (value, real, owner, nopo 등)
  submitted_by bigint references users(id) on delete set null,
  submitter_handle text,                               -- "OOO님 제보" 표시용 닉네임 스냅샷
  status text not null default 'published' check (status in ('published', 'hidden')),
  votes_count int not null default 0,                  -- food_votes 수 캐시 (티어 정렬용)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists food_picks_status_votes on food_picks (status, votes_count desc, id desc);
create index if not exists food_picks_area on food_picks (area) where status = 'published';
create index if not exists food_picks_submitter on food_picks (submitted_by) where submitted_by is not null;

-- 1인당 가게별 1회 추천(+1) + 키워드(최대 3) + 상황/가성비 투표 + 짧은 응원 한마디
create table if not exists food_votes (
  pick_id bigint not null references food_picks(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  keywords text[] not null default '{}',
  situation text,
  value_feel text,
  note text check (note is null or char_length(note) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (pick_id, user_id)
);
create index if not exists food_votes_pick_time on food_votes (pick_id, updated_at desc);
create index if not exists food_votes_user on food_votes (user_id, updated_at desc);

-- 유저 숨은 맛집 제보 대기열 (주인장이 /admin/picks에서 1클릭 채택)
create table if not exists food_tips (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  name text not null,
  address text not null default '',
  lat double precision,
  lng double precision,
  reason text not null,
  signature_menu text,
  owner_point text,                                    -- 사장님 인상 깊었던 점 / 신념
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  approved_pick_id bigint references food_picks(id) on delete set null,
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists food_tips_status_time on food_tips (status, created_at desc);
create index if not exists food_tips_user_time on food_tips (user_id, created_at desc);

-- 가볼게요 (찜)
create table if not exists food_bookmarks (
  pick_id bigint not null references food_picks(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pick_id, user_id)
);
create index if not exists food_bookmarks_user on food_bookmarks (user_id, created_at desc);

alter table food_picks enable row level security;
alter table food_votes enable row level security;
alter table food_tips enable row level security;
alter table food_bookmarks enable row level security;
