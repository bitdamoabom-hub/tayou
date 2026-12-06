import { getSql } from '@/lib/db.ts';
import { loopToward, transferUpdn, type FastTransfer } from '@/lib/fast-info.ts';
import { parseLngLat, type LatLng } from '@/lib/geo.ts';
import { errText } from '@/lib/i18n/server.ts';
import { attachTripHints, transferStationNames } from '@/lib/route-hints.ts';
import type { ExitsMap } from '@/lib/subway-exits.ts';
import subwayExitsJson from '@/lib/subway-exits.json' with { type: 'json' };
import { g, times } from '@/lib/subway-line-source.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import { buildNet, type Net, type TransitFile } from '@/lib/transit-graph.ts';
import { addBus, pickWays, raptor } from '@/lib/transit-route.ts';
import { toTrips } from '@/lib/transit-trips.ts';
import { parseAtMinute } from '@/lib/trip-options.ts';
import transitJson from '@/lib/transit-graph.json';

const SUBWAY_EXITS = subwayExitsJson as unknown as ExitsMap;
const inKorea = (p: LatLng) => p.lng > 124 && p.lng < 132 && p.lat > 33 && p.lat < 39;
let net: Net | null = null; // built once per server instance (~60 ms)
let line2Loop: string[] | null = null; // Line 2 loop station names in code order, read once per instance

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
    const sql = getSql();
    const rows = ids.length ? await sql`select id::text as id, min(name) as name from stations where id = any(${ids}::bigint[]) group by id` : [];
    const baseTrips = toTrips(net, js, new Map(rows.map(r => [r.id as string, r.name as string])), minute);
    const xferNames = transferStationNames(baseTrips);
    const transfersByKey = new Map<string, Omit<FastTransfer, 'stn'>[]>();
    if (xferNames.length) {
      const [xferRows, loopRows] = await Promise.all([
        sql`select name, line, end_stn as "end", to_line as "toLine", to_next as "toNext", car, door from fast_transfers
            where name = any(${xferNames}::text[]) order by name, line, end_stn, to_line, to_next, car, door`,
        line2Loop ? Promise.resolve(null) : sql`select name from subway_lines where line = '02호선' and station_cd between '0201' and '0243' order by station_cd`,
      ]);
      if (loopRows) line2Loop = loopRows.map(r => r.name as string);
      for (const r of xferRows) {
        const name = r.name as string;
        const item: Omit<FastTransfer, 'stn'> = {
          line: r.line as string, end: r.end as string, toLine: r.toLine as string, toNext: r.toNext as string,
          car: Number(r.car), door: Number(r.door),
        };
        if (item.line === '2호선' && line2Loop) item.toward = loopToward(name, item.end, line2Loop) ?? undefined;
        const updn = transferUpdn(g, name, item.line, item.end, item.toward);
        if (updn) item.updn = updn;
        const k = matchKey(name);
        transfersByKey.set(k, [...(transfersByKey.get(k) ?? []), item]);
      }
    }
    const trips = attachTripHints(baseTrips, from, to, SUBWAY_EXITS, transfersByKey);
    return Response.json({ trips }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } });
  } catch (e) {
    console.error('route/transfer', e);
    return Response.json({ error: 'upstream', message: errText(req, 'err.routeFail') }, { status: 502 });
  }
}
