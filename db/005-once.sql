-- "다음 버스 한 번만 알려줘": a one-off alert for one KST date. The Worker turns it off once sent; GET /api/alerts
-- deletes ones from past days.
alter table alerts add column if not exists once_on date;
