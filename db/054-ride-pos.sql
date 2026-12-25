-- 지하철 알림: the train's row its arrival is counted from (lib/subway-ride.ts keepPos), kept between Worker rounds.
-- Run before deploying the Worker (it reads both columns). Old code ignores them. Re-runnable.
alter table subway_rides add column if not exists pos jsonb;  -- 하차 알림: my train
alter table subway_polls add column if not exists pos jsonb;  -- 승차 알림: the trains on a station's board
