-- Run once (Supabase SQL editor). Safe to re-run.
-- 빠른 환승: the car-door nearest the passage to another line. Filled by npm run import-fast-transfers <csv>. Spec §6.
create table if not exists fast_transfers (
  name text not null references subway_stations(name) on delete cascade,
  line text not null,                 -- LINES[id].name ("2호선", "신분당")
  end_stn text not null,              -- 종착역 of the train you are on ('' when the file leaves it blank)
  to_line text not null,              -- line to change to, as the file writes it ("인천1호선")
  to_next text not null,              -- its next stop = direction after changing ('' when blank)
  car smallint not null,
  door smallint not null
);
create index if not exists fast_transfers_name_idx on fast_transfers (name);
alter table fast_transfers enable row level security;
