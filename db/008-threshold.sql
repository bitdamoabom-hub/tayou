-- "N정거장 전" 3~10 (was 3 or 5). Widens the check only: safe to run before the new code deploys. Re-runnable.
alter table alerts drop constraint if exists alerts_threshold_check;
alter table alerts add constraint alerts_threshold_check check (threshold between 3 and 10);
