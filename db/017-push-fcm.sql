-- Android app (Capacitor) devices get FCM instead of web push: endpoint = FCM token, no p256dh/auth.
alter table push_subscriptions add column if not exists kind text not null default 'web' check (kind in ('web', 'fcm'));
alter table push_subscriptions alter column p256dh drop not null, alter column auth drop not null;
