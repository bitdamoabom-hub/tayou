-- 안드로이드 잠금화면 실시간 알림(live FCM): 사용자별로 마지막에 보낸 내용의 서명과 그날 끝낸 날짜.
-- Worker가 매 회차 만든 내용이 sig와 같으면 다시 보내지 않는다(정류장을 읽은 회차에 90초 넘었으면 같은 내용도 다시: 폰은 6분 갱신 없으면 내림).
-- ended_on = 마지막으로 end를 보낸(또는 울린 뒤라 보내지 않고 끝낸) 날. 그 뒤 새 시간대가 오면 다시 올린다.
-- items = 마지막에 보낸 대기 줄(버스·지하철 cron이 서로의 줄을 지우지 않게), 탑승·end 뒤엔 null.
-- rang_at = 마지막으로 울린(알림을 대신한 live) 때: 60초는 조용한 갱신을, 3분은 end 푸시를 하지 않는다.
create table if not exists live_state (
  user_id bigint primary key references users(id) on delete cascade,
  sig text not null,
  sent_at timestamptz not null default now(),
  ended_on date
);
alter table live_state add column if not exists items jsonb;
alter table live_state add column if not exists rang_at timestamptz;
alter table live_state enable row level security;
