-- 버스 승차 알림: when each watched route's newest bus left its first stop (lib/unseen.ts withUnseen), { "<route>": { plate, seq, at } }.
-- Run before deploying the Worker (it reads the column). Old code ignores it. Re-runnable.
alter table station_polls add column if not exists gone jsonb;
