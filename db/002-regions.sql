-- Adds Seoul: every station key becomes (region, id). Run once on a DB created from the original schema.sql.
alter table stations add column region text not null default 'gg' check (region in ('gg', 'seoul'));
alter table stations add column hidden boolean not null default false;
alter table alerts drop constraint alerts_station_id_fkey;
alter table stations drop constraint stations_pkey;
alter table stations add primary key (region, id);
alter table alerts add column region text not null default 'gg';
alter table alerts add constraint alerts_station_fkey foreign key (region, station_id) references stations (region, id);
alter table station_polls add column region text not null default 'gg';
alter table station_polls drop constraint station_polls_pkey;
alter table station_polls add primary key (region, station_id);
