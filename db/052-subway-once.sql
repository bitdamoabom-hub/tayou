-- 지하철 "지금 한 번만" 알림: once_on = the service day (KST − 4h) it is for. The Worker turns it off once sent; GET /api/subway/alerts deletes past ones.
-- Apply before deploying the Worker, and the Worker before the app: both read once_on, and an older Worker would leave a one-off on after it rang.
-- Safe to re-run.
alter table subway_alerts add column if not exists once_on date;

-- As in 027, with subway one-offs deleted like the bus ones and never counted as the regular alert that is kept.
create or replace function trim_to_free(uid bigint) returns void language sql as $$
  delete from alerts where user_id = uid and once_on is not null;
  delete from subway_alerts where user_id = uid and once_on is not null;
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
