-- 탔어요 횟수: 무료는 하루(한국 시간) 2번까지(lib/plan.ts RIDES_PER_DAY, 2026-11-26). 타는 중인 차를 바꾸는 건 세지 않음. 다시 돌려도 안전.
alter table users add column if not exists rides_on date;
alter table users add column if not exists rides_n smallint not null default 0;
