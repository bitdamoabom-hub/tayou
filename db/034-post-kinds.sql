-- Run once (Supabase SQL editor or the app's own DATABASE_URL role), BEFORE deploying the app that writes the new kinds. Safe to re-run.
-- 글쓰기 1단계 새 디자인 (11-23): 동네 이야기 = 맛집·카페, 생활정보(life), 일상·취미(daily), 질문·답변, 동네 소식; new map report 승하차 불편(boarding).
-- 'lost' and 'safety' stay allowed so older posts keep working; new posts can't take them (lib/community.ts CATEGORIES).
alter table posts drop constraint if exists posts_category_check;
alter table posts add constraint posts_category_check check (category in
  ('question', 'lost', 'safety', 'news', 'food', 'life', 'daily', 'parking', 'hazard', 'animal', 'found', 'stop_issue', 'boarding'));
