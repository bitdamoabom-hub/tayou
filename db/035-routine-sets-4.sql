-- 출퇴근 루틴: subscribers get 4 sets (was 2), lib/plan.ts ROUTINE_SETS (user decision 2026-11-23).
alter table routines drop constraint if exists routines_set_no_check;
alter table routines add constraint routines_set_no_check check (set_no between 1 and 4);
