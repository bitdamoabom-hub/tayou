-- 첫차 알림 (subway): the first train comes from the same timetable call as the last train (lib/subway-last.ts), so it is
-- cached next to it; a subway alert can be kind 'first'. Apply before deploying the main app or the Worker: both read these.
-- Plan: docs/superpowers/plans/2026-11-18-first-train-alert.md
alter table subway_last add column if not exists first_time text;
alter table subway_last add column if not exists first_dest text;

alter table subway_alerts drop constraint if exists subway_alerts_kind_check;
alter table subway_alerts add constraint subway_alerts_kind_check check (kind in ('arrival', 'last', 'first'));
alter table subway_alerts drop constraint if exists subway_alerts_check;
alter table subway_alerts add constraint subway_alerts_check
  check (kind in ('last', 'first') or (start_time is not null and end_time is not null and start_time < end_time and (threshold is not null or lead_min is not null)));

-- Free limits: 첫차 counts as a regular alert (lib/plan.ts subwayAlertClass), so trim it with the arrival ones.
create or replace function trim_to_free(uid bigint) returns void language sql as $$
  delete from alerts where user_id = uid and once_on is not null;
  update alerts set active = false where user_id = uid and kind = 'last' and active;
  update alerts set active = false where user_id = uid and kind = 'arrival' and once_on is null and active
    and id <> (select min(id) from alerts where user_id = uid and kind = 'arrival' and once_on is null and active);
  update subway_alerts set active = false where user_id = uid and kind = 'last' and active;
  update subway_alerts set active = false where user_id = uid and kind in ('arrival', 'first') and active
    and id <> (select min(id) from subway_alerts where user_id = uid and kind in ('arrival', 'first') and active);
$$;
revoke execute on function trim_to_free(bigint) from public, anon, authenticated;
