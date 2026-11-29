import { getSql } from '@/lib/db.ts';
import { parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { g, times } from '@/lib/subway-line-source.ts';
import { buildNet, type Net, type TransitFile } from '@/lib/transit-graph.ts';
import { addBus, pickWays, raptor } from '@/lib/transit-route.ts';
import { toTrips } from '@/lib/transit-trips.ts';
import { parseAtMinute } from '@/lib/trip-options.ts';
import transitJson from '@/lib/transit-graph.json';

const inKorea = (p: LatLng) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;
let net: Net | null = null; // built once per server instance (~60 ms)

// GET /api/route/transfer?from=lng,lat&to=lng,lat — 길찾기 2단계: the fastest ways with changes, plus each one with a bus added for a long
// last walk (적게 걷기, addBus, 2026-11-29), picked by pickWays (lib/transit-route.ts). No upstream calls: the network is in memory; one DB read names the bus stops in the answer.
// Cached 60 s: which routes run depends on the time of day.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const from = parseLngLat(q.get('from')), to = parseLngLat(q.get('to'));
  const atParam = q.get('at');
  const atMin = parseAtMinute(atParam);
  if (!from || !to || !inKorea(from) || !inKorea(to) || (atParam !== null && atMin === null)) {
    return Response.json({ error: 'bad', message: errText(req, 'err.bad') }, { status: 400 });
  }
  try {
    net ??= buildNet(transitJson as unknown as TransitFile, g, times);
    const minute = atMin ?? (Math.floor(Date.now() / 60_000) + 9 * 60) % 1440; // KST
    const fast = raptor(net!, from, to, minute);
    const js = pickWays(fast, fast.map(j => addBus(net!, j, to, minute)).filter(j => j !== null));
    const ids = [...new Set(js.flatMap(j => j.legs.flatMap(l => [l.board, l.off])).map(s => net!.stops[s].bus?.id).filter((id): id is string => !!id))];
    const rows = ids.length ? await getSql()`select id::text as id, min(name) as name from stations where id = any(${ids}::bigint[]) group by id` : [];
    const trips = toTrips(net, js, new Map(rows.map(r => [r.id as string, r.name as string])), minute);
    return Response.json({ trips }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } });
  } catch (e) {
    console.error('route/transfer', e);
    return Response.json({ error: 'upstream', message: errText(req, 'err.routeFail') }, { status: 502 });
  }
}
