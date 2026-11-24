-- 안드로이드 잠금화면 실시간 알림(live FCM): 사용자별로 마지막에 보낸 내용의 서명과 그날 끝낸 날짜.
-- Worker가 매 회차 만든 내용이 sig와 같으면 다시 보내지 않고, ended_on이 오늘이면 그날은 다시 올리지 않는다.
create table if not exists live_state (
  user_id bigint primary key references users(id) on delete cascade,
  sig text not null,
  sent_at timestamptz not null default now(),
  ended_on date
);
alter table live_state enable row level security;
