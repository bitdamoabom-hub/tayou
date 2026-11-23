import { getSql } from '@/lib/db.ts';
import { g } from '@/lib/subway-line-source.ts';
import { linesByName } from '@/lib/subway-ride.ts';

let byName: Map<string, string[]> | null = null;

// GET /api/routes/:routeId/hubs → { data: [{ id, routes, lines }] } for each stop of the route: how many bus routes stop there and
// which subway lines are a short walk away (250 m). The 루틴 환승 picker suggests good places to change with it. DB only, no API calls.
export async function GET(_req: Request, { params }: { params: Promise<{ routeId: string }> }) {
  const { routeId } = await params;
  if (!/^\d{1,12}$/.test(routeId)) return Response.json({ error: 'bad request' }, { status: 400 });
  const rows = await getSql()`
    with st as (
      select distinct s.station_id, (select geom from stations where id = s.station_id limit 1) as geom
      from bus_route_stops s where s.route_id = ${routeId})
    select st.station_id::text as id,
      (select count(distinct r.route_id)::int from bus_route_stops r where r.station_id = st.station_id) as routes,
      coalesce((select array_agg(ss.name) from subway_stations ss where st_dwithin(ss.geom, st.geom, 250)), '{}') as near
    from st where st.geom is not null`;
  const at = (byName ??= linesByName(g));
  const data = rows.map(r => ({ id: r.id as string, routes: r.routes as number, lines: [...new Set((r.near as string[]).flatMap(n => at.get(n) ?? []))] }));
  return Response.json({ data }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } }); // routes change about monthly
}
