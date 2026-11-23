-- 출퇴근 루틴: a leg that goes straight (no transfer) may say where it gets off (lib/routine-transfer.ts LegDest {name, seq}).
-- 탔어요 picks it for me, and the 퇴근 builder can fill the way back from it. A changing leg keeps its end in transfer.dest.
alter table routines add column if not exists dest jsonb;
