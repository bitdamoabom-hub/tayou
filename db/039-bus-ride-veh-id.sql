-- 버스 하차 알림, Seoul routes: the bus's vehId (ws.bus.go.kr), filled by the Worker from the route positions the first time it sees
-- the plate. A route ridden by one person alone is then read with getBusPosByVehId (its own 10,000/day) instead of the route-wide
-- positions (spec 2026-11-24-seoul-bus-api-split). null = not seen yet, or a Gyeonggi route.
alter table bus_rides add column if not exists veh_id text;
