-- 출퇴근 루틴 세트 (everyone until the launch switch, then subscribers): a set = 출근 + 퇴근 legs, each leg a routines row that owns one alert.
-- Routine alerts are ordinary alerts flagged `routine` (the Worker treats them like any other) and don't count toward the regular limit.
-- Apply before deploying the main app: lib/subscription.ts reads `routine`. Safe to re-run.
-- Spec: docs/superpowers/specs/2026-11-18-routine-alerts-design.md · Plan: docs/superpowers/plans/2026-11-18-routine-alerts.md
alter table alerts add column if not exists routine boolean not null default false;
alter table subway_alerts add column if not exists routine boolean not null default false;

alter table routines add column if not exists set_no smallint check (set_no in (1, 2));
alter table routines add column if not exists leg text check (leg in ('go', 'back'));
alter table routines add column if not exists alert_id bigint references alerts(id) on delete set null;
alter table routines add column if not exists subway_alert_id bigint references subway_alerts(id) on delete set null;
alter table routines add column if not exists paused_on date; -- 오늘만 쉬기 (the alerts get last_notified_on = that day too)
create unique index if not exists routines_set_leg_idx on routines (user_id, set_no, leg) where set_no is not null;

-- Free limits: routine alerts go off (the sets stay saved); the one regular alert kept per mode is never a routine alert.
create or replace function trim_to_free(uid bigint) returns void language sql as $$
  delete from alerts where user_id = uid and once_on is not null;
  update alerts set active = false where user_id = uid and routine and active;
  update subway_alerts set active = false where user_id = uid and routine and active;
  update alerts set active = false where user_id = uid and kind = 'last' and active;
  update alerts set active = false where user_id = uid and kind = 'arrival' and once_on is null and active and not routine
    and id <> (select min(id) from alerts where user_id = uid and kind = 'arrival' and once_on is null and active and not routine);
  update subway_alerts set active = false where user_id = uid and kind = 'last' and active;
  update subway_alerts set active = false where user_id = uid and kind in ('arrival', 'first') and active and not routine
    and id <> (select min(id) from subway_alerts where user_id = uid and kind in ('arrival', 'first') and active and not routine);
$$;
revoke execute on function trim_to_free(bigint) from public, anon, authenticated;
