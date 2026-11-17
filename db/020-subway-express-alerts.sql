-- 급행 알림: an arrival alert that counts only 급행/특급 trains (lib/subway-alert-logic.ts). Existing alerts stay as they are.
-- Apply before deploying the main app or the Worker: both select this column. Plan: docs/superpowers/plans/2026-11-17-subway-express.md
alter table subway_alerts add column if not exists express_only boolean not null default false;
