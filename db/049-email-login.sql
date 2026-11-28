-- Email code login (app/api/auth/email/*): one row per code sent. The rows are also the send counter for the limits in
-- lib/email-login.ts (per email per day, per IP per hour, per day, per month). Code and IP are stored as HMACs only.
-- Rows older than 40 days are deleted by the send route. New table only: safe to run before the new code deploys. Re-runnable.
create table if not exists email_codes (
  id bigserial primary key,
  email text not null,                 -- lowercased
  code_hash text not null,             -- HMAC of email + code
  ip_hash text,                        -- HMAC of the client IP
  is_new boolean not null,             -- no account had this email when sent: these stop once the month reaches the cap
  tries smallint not null default 0,   -- wrong codes entered
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_codes_email on email_codes (email, created_at desc);
create index if not exists email_codes_ip on email_codes (ip_hash, created_at desc);
create index if not exists email_codes_created on email_codes (created_at);
alter table email_codes enable row level security;
