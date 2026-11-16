-- Monthly subscription bought in the Android app (Google Play). One row per Play purchase token; a user is paid while
-- any of their rows has expires_at in the future. Kept current by /api/billing/google (purchase) and /api/billing/rtdn (Play notifications).
create table if not exists subscriptions (
  purchase_token text primary key,
  user_id bigint not null references users(id) on delete cascade,
  product_id text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on subscriptions (user_id);
alter table subscriptions enable row level security;

-- Free limits (lib/plan.ts LIMITS.free): one active regular alert per mode, no one-offs, no last-train alerts.
-- Turns extras off (deletes one-offs); keeps the oldest regular alert of each mode.
create or replace function trim_to_free(uid bigint) returns void language sql as $$
  delete from alerts where user_id = uid and once_on is not null;
  update alerts set active = false where user_id = uid and kind = 'last' and active;
  update alerts set active = false where user_id = uid and kind = 'arrival' and once_on is null and active
    and id <> (select min(id) from alerts where user_id = uid and kind = 'arrival' and once_on is null and active);
  update subway_alerts set active = false where user_id = uid and kind = 'last' and active;
  update subway_alerts set active = false where user_id = uid and kind = 'arrival' and active
    and id <> (select min(id) from subway_alerts where user_id = uid and kind = 'arrival' and active);
$$;
revoke execute on function trim_to_free(bigint) from public, anon, authenticated;

-- Existing users start on the free plan (2026-11-16 decision).
select trim_to_free(id) from users;
