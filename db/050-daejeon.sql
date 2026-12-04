-- Daejeon stops (region 'dj'). Run before npm run import-stations -- dj and npm run import-bus-routes -- dj. Ids: lib/region.ts.
alter table stations drop constraint if exists stations_region_check;
alter table stations add constraint stations_region_check check (region in ('gg', 'seoul', 'dj'));
