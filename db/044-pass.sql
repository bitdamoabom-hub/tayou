-- 오늘 패스: 무료 사용자가 알림을 만들기 전 쿠팡에 한 번 들르면 그날(한국 시간) 밤 12시까지 다시 안 물어봄. 날짜만 저장. 다시 돌려도 안전.
alter table users add column if not exists pass_on date;
