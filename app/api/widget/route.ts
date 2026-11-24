import { getSql } from '@/lib/db.ts';
import { isRegion } from '@/lib/arrivals.ts';
import { busCdn, busHeaders } from '@/lib/bus-cache.ts';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import type { RouteStop } from '@/lib/bus-position.ts';
import type { SubwayLine } from '@/lib/subway.ts';
import { busRow, subwayRow, type WidgetRow } from '@/lib/widget-card.ts';
import { fetchHedged } from '@/lib/http.ts';

// GET /api/widget?b=gg:206000001:200000012:5&s=사당:1004:상행:7 — for the Android widget; no login. b= region:stopId:routeId:walkMin,
// s= name:lineId:updn:walkMin (walk may be empty), 0~2 of each, 2 in all. The numbers come from the same handlers the screens call
// (same quota counters, same memory/CDN caching). They are fetched over HTTP on purpose: with BUS_CDN=1 N widgets then share the
// CDN's 20 s copy with the screens instead of each spending the shared TAGO/Seoul quota; off, the handlers' own memos apply.
const bad = () => Response.json({ error: 'param' }, { status: 400 });
const walk = (v: string | undefined) => (v ? Number(v) : null);

// One request, no hedge (a second one would double the upstream spend); null on any failure so the row is just left out.
const get = <T,>(url: URL) => fetchHedged(url.href, { timeoutMs: 6000 }).then(r => (r.ok ? (r.json() as Promise<T>) : null), () => null);

export async function GET(req: Request) {
  const o = new URL(req.url), q = o.searchParams, now = new Date();
  const bs = q.getAll('b').map(v => v.split(':')), ss = q.getAll('s').map(v => v.split(':'));
  if (bs.length + ss.length > 2 || (!bs.length && !ss.length)) return bad();
  if (bs.some(([r, id, rid, w]) => !isRegion(r) || !/^\d{6,12}$/.test(id ?? '') || !/^\d{6,12}$/.test(rid ?? '') || (w && !/^\d{1,3}$/.test(w)))) return bad();
  if (ss.some(([n, l, u, w]) => !n || n.length > 30 || !l || !u || (w && !/^\d{1,3}$/.test(w)))) return bad();

  const busRows = bs.map(async ([region, id, routeId, w]): Promise<WidgetRow | null> => {
    const [arr, stops, [st]] = await Promise.all([
      get<{ arrivals: Arrival[] }>(new URL(`/api/stations/${region}/${id}/arrivals`, o)),
      get<{ data: RouteStop[] }>(new URL(`/api/routes/${routeId}/stops`, o)),
      getSql()`select name from stations where region = ${region} and id = ${id}`,
    ]);
    return arr && busRow(arr.arrivals, stops?.data ?? [], { region, id, routeId: Number(routeId), place: st?.name ?? '', walkMin: walk(w) }, now);
  });
  // One subway call per station even when both picks are on it (the handler's own 10 s memory covers the repeat anyway).
  const subRows = ss.map(async ([name, lineId, updn, w]): Promise<WidgetRow | null> => {
    const d = (await get<{ lines: SubwayLine[] }>(new URL(`/api/subway/arrivals?name=${encodeURIComponent(name)}`, o)))
      ?.lines.find(l => l.id === lineId)?.directions.find(x => x.updn === updn);
    // subwayRow does not filter: keep this line and direction only, and drop trains already past (stale feed).
    const trains = (d?.trains ?? []).filter(t => { const s = t.sched ?? t.rawSec; return s !== null && t.at + s * 1000 >= now.getTime(); });
    return d ? subwayRow(trains, { name, lineId, updn, place: d.heading, walkMin: walk(w) }, now) : null;
  });

  const rows = (await Promise.all([...busRows, ...subRows])).filter((r): r is WidgetRow => r !== null);
  return Response.json({ at: kstNow(now).time.slice(0, 5), rows }, { headers: busHeaders('stop', busCdn()) });
}
