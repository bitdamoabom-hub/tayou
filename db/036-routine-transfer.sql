-- 출퇴근 루틴 환승 1단계 (lib/routine-transfer.ts): a leg may say where I get off and what I take next. Tapping 탔어요 on that
-- ride copies it onto the ride, and the 하차 알림 then says which bus/train to catch there.
alter table routines add column if not exists transfer jsonb;
alter table bus_rides add column if not exists transfer jsonb;
alter table subway_rides add column if not exists transfer jsonb;
