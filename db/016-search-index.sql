-- Stop search (/api/stations/search) matches anywhere in the name ("%수원역%") or the 5-digit stop number:
-- a trigram index for the first and an expression index for the second, so it stops reading all 45k rows.
create extension if not exists pg_trgm with schema extensions;
create index if not exists stations_name_trgm_idx on stations using gin (name extensions.gin_trgm_ops);
create index if not exists stations_mobile_no_idx on stations (trim(mobile_no));
