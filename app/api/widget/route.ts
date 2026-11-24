import { getSql } from '@/lib/db.ts';
import { isRegion } from '@/lib/arrivals.ts';
import { busCdn, busHeaders } from '@/lib/bus-cache.ts';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import type { RouteStop } from '@/lib/bus-position.ts';
import type { SubwayLine } from '@/lib/subway.ts';
import { busRow, subwayRow, type WidgetRow } from '@/lib/widget-card.ts';
import { GET as arrivalsApi } from '../stations/[region]/[id]/arrivals/route.ts';
import { GET as routeApi } from '../routes/[routeId]/[kind]/route.ts';
import { GET as subwayApi } from '../subway/arrivals/route.ts';

// GET /api/widget?b=gg:206000001:200000012:5&s=사당:1004:상행:7 — for the Android widget; no login. b= region:stopId:routeId:walkMin,
// s= name:lineId:updn:walkMin (walk may be empty), 0~2 of each, 2 in all. The numbers come from the same handlers the screens call
// (same quota counters, same memory/CDN caching), run in-process so a widget refresh costs no more than a screen poll.
const bad = () => Response.json({ error: 'param' }, { status: 400 });
const walk = (v: string | undefined) => (v ? Number(v) : null);

async function json<T>(r: Response): Promise<T | null> { return r.ok ? ((await r.json()) as T) : null; }

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, now = new Date();
  const bs = q.getAll('b').map(v => v.split(':')), ss = q.getAll('s').map(v => v.split(':'));
  if (bs.length + ss.length > 2 || (!bs.length && !ss.length)) return bad();
  if (bs.some(([r, id, rid, w]) => !isRegion(r) || !/^\d{6,12}$/.test(id ?? '') || !/^\d{6,12}$/.test(rid ?? '') || (w && !/^\d{1,3}$/.test(w)))) return bad();
  if (ss.some(([n, l, u, w]) => !n || n.length > 30 || !l || !u || (w && !/^\d{1,3}$/.test(w)))) return bad();

  const busRows = bs.map(async ([region, id, routeId, w]): Promise<WidgetRow | null> => {
    const [arr, stops, [st]] = await Promise.all([
      json<{ arrivals: Arrival[] }>(await arrivalsApi(new Request(req.url), { params: Promise.resolve({ region, id }) })),
      routeApi(new Request(req.url), { params: Promise.resolve({ routeId, kind: 'stops' }) }).then(r => json<{ data: RouteStop[] }>(r)),
      getSql()`select name from stations where region = ${region} and id = ${id}`,
    ]);
    return arr && busRow(arr.arrivals, stops?.data ?? [], { region, id, routeId: Number(routeId), place: st?.name ?? '', walkMin: walk(w) }, now);
  });
  // One subway call per station even when both picks are on it (the handler's own 10 s memory covers the repeat anyway).
  const subRows = ss.map(async ([name, lineId, updn, w]): Promise<WidgetRow | null> => {
    const d = (await json<{ lines: SubwayLine[] }>(await subwayApi(new Request(`${new URL(req.url).origin}/api/subway/arrivals?name=${encodeURIComponent(name)}`))))
      ?.lines.find(l => l.id === lineId)?.directions.find(x => x.updn === updn);
    // subwayRow does not filter: keep this line and direction only, and drop trains already past (stale feed).
    const trains = (d?.trains ?? []).filter(t => { const s = t.sched ?? t.rawSec; return s !== null && t.at + s * 1000 >= now.getTime(); });
    return d ? subwayRow(trains, { name, lineId, updn, place: d.heading, walkMin: walk(w) }, now) : null;
  });

  const rows = (await Promise.all([...busRows, ...subRows])).filter((r): r is WidgetRow => r !== null);
  return Response.json({ at: kstNow(now).time.slice(0, 5), rows }, { headers: busHeaders('stop', busCdn()) });
}
