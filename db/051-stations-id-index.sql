-- Lookups by stop id alone (route stops → stations: lib/near-reach.ts, route/direct, hubs, route stops) read the whole (region, id)
-- index each time: 1.4 ms × 11,126 stops = 16 s for /api/places/stops at 강남역 (2026-12-22). Run outside a transaction.
create index concurrently if not exists stations_id_idx on stations (id);
