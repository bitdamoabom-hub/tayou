-- 네이버 플레이스에서 모은 맛집(scripts/naver-places.py)을 food_picks에 넣기 위한 열. 기능에서 걸러 쓰는 칸 위주.
--   cuisine: 앱 기준 음식 종류(한식·고기/구이·회/해산물·일식·중식·양식·아시안·분식·술집·브런치/카페·기타), naver_category: 네이버 원본
--   tags: 단체·예약·주차·반려동물·포장·배달·아이동반·와이파이, price_level: 대표 메뉴 가격 중간값 1(~1만)~4(4만 초과)
--   menus(jsonb): [{name, price(int|null), price_text, repr, desc}], hours_json: 요일별 영업시간(지금 영업 중 계산용)
--   images: 대표 사진 + 음식 사진 링크 최대 5장, station_name·walk_min: 가장 가까운 지하철역과 도보 분(직선거리 기준 추정)
alter table food_picks
  add column if not exists source text not null default 'editor' check (source in ('editor', 'naver')),
  add column if not exists naver_place_id text,
  add column if not exists naver_category text,
  add column if not exists cuisine text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists price_level smallint check (price_level between 1 and 4),
  add column if not exists hours_json jsonb,
  add column if not exists images text[] not null default '{}',
  add column if not exists station_name text,
  add column if not exists walk_min smallint,
  add column if not exists collected_at timestamptz;
create unique index if not exists food_picks_naver on food_picks (naver_place_id) where naver_place_id is not null;
create index if not exists food_picks_cuisine on food_picks (cuisine) where status = 'published';
create index if not exists food_picks_station on food_picks (station_name) where status = 'published';
