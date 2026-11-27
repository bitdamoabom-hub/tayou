-- "N정거장 전" 1~10 (was 3~10; 2026-11-27, user: 1정거장 전까지). Widens the check only: safe to run before the new code deploys. Re-runnable.
alter table alerts drop constraint if exists alerts_threshold_check;
alter table alerts add constraint alerts_threshold_check check (threshold between 1 and 10);
