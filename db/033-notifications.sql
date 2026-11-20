-- 받은 알림 (the 알림 tab feed): every push the Worker sent, kept briefly — gone 30 minutes after it was seen, or after 24 hours
-- unseen (the Worker prunes every 10 minutes; the API never returns older ones). Alert settings (alerts, subway_alerts, routines)
-- are untouched. Apply before deploying the main app or the Worker: both use this table. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
-- No foreign key to users: applied as `postgres` (Supabase connector), which may not reference tayou_app's tables. Account deletion
-- removes the rows itself (app/api/me/route.ts DELETE); anything left goes with the prune within 24 hours.
create table if not exists notifications (
  id bigserial primary key,
  user_id bigint not null,
  sent_at timestamptz not null default now(),
  mode text not null check (mode in ('bus', 'subway')),
  kind text not null check (kind in ('arrival', 'once', 'last', 'first', 'missed', 'ride', 'notice')),
  routine boolean not null default false,
  title text not null check (char_length(title) <= 80),
  body text not null check (char_length(body) <= 300),
  url text not null,
  place text,
  read_at timestamptz
);
create index if not exists notifications_user_idx on notifications (user_id, id desc);
alter table notifications enable row level security; -- server only, like the other tables
-- tayou_app doesn't own this table (and has no BYPASSRLS), so it needs a policy; anon and authenticated get nothing.
drop policy if exists notifications_app on notifications;
create policy notifications_app on notifications for all to tayou_app using (true) with check (true);
revoke all on notifications from anon, authenticated;
grant select, insert, update, delete on notifications to tayou_app;
grant usage, select on sequence notifications_id_seq to tayou_app;
