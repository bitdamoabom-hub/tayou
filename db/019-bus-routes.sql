-- Every bus route with its stops (scripts/import-bus-routes.ts, re-run by hand about monthly). Lets screens and alerts pick the
-- ~500,000/day APIs: city_code = the TAGO city to ask (null for Seoul-only routes); in_seoul = in Seoul's route list, so
-- arrive/getArrInfoByRouteAll serves it (Gyeonggi routes through Seoul too). Spec: docs/superpowers/specs/2026-11-17-bus-quota-design.md.
create table if not exists bus_routes (
  route_id bigint primary key,
  city_code integer,
  in_seoul boolean not null default false,
  route_no text not null,
  route_tp text,
  start_node text,
  end_node text,
  fetched_on date not null
);

-- station_id: Gyeonggi = GBIS id (TAGO GGB…), Seoul = stId; same ids as stations.id. A looping route lists a stop twice.
create table if not exists bus_route_stops (
  route_id bigint references bus_routes on delete cascade,
  seq smallint,
  station_id bigint,
  primary key (route_id, seq)
);
create index if not exists bus_route_stops_station_idx on bus_route_stops (station_id);

alter table bus_routes enable row level security;
alter table bus_route_stops enable row level security;
