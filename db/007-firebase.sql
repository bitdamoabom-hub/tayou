-- Kakao login removed (2026-11-14): run AFTER the Firebase build is deployed. Deletes every old Kakao account and,
-- by cascade, its alerts and push subscriptions (user decision: no migration to Google accounts).
delete from users where firebase_uid is null;
alter table users drop column if exists kakao_id, drop column if exists access_token_enc, drop column if exists refresh_token_enc,
  drop column if exists access_expires_at, drop column if exists refresh_expires_at, drop column if exists kakao_status;
alter table users alter column firebase_uid set not null;
