-- 받은 알림 (the 알림 tab feed): every push the Worker sent, kept briefly — gone 30 minutes after it was seen, or after 24 hours
-- unseen (the Worker prunes every 10 minutes; the API never returns older ones). Alert settings (alerts, subway_alerts, routines)
-- are untouched. Apply before deploying the main app or the Worker: both use this table. Safe to re-run.
-- Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
create table if not exists notifications (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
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
