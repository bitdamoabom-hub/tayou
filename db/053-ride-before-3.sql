-- 지하철 탔어요 "3정거장 전" (0 = 당역, was 0~2). Widens the check only: safe to run before the new code deploys. Re-runnable.
alter table subway_rides drop constraint if exists subway_rides_before_check;
alter table subway_rides add constraint subway_rides_before_check check (before between 0 and 3);
