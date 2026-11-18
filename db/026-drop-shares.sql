-- Run once. Safe to re-run.
-- 공유 링크 기능을 없애서(2026-11-18, 보안 점검: 보낸 사람이 링크를 끝낼 수 없었음) 그 표도 지워요. db/024 참고.
drop table if exists shares;
