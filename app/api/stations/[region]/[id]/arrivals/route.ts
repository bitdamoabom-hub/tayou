import { getSql } from '@/lib/db.ts';
import { isCommute, screenQuota } from '@/lib/quota.ts';
import { isRegion } from '@/lib/region.ts';
import { fetchDjArrivals } from '@/lib/daejeon.ts';
import { fetchArrivals } from '@/lib/gbis.ts';
import { fetchSeoulArrivals, routeArrivalsUrl } from '@/lib/seoul.ts';
import { fetchTagoArrivals, routesAt } from '@/lib/tago.ts';
import { djStop, ggStop, seoulStop, type RouteAt } from '@/lib/stop-arrivals.ts';
import { fetchHedged } from '@/lib/http.ts';
import type { Arrival } from '@/lib/alert-logic.ts';
import { memo } from '@/lib/memo.ts';
import { busTone } from '@/lib/near-stops.ts';
import { busCdn, busHeaders } from '@/lib/bus-cache.ts';
import { seoulRouteCopy } from '@/lib/bus-live.ts';

// Caching (lib/bus-cache.ts). BUS_CDN off (test deploys): each upstream call is kept 20 s in this server's memory (TAGO per city
// and stop, the Seoul route copy shared with the route API, the Seoul stop API), never the whole result, so lags don't stack.
// On (launch): the CDN keeps each stop 20 s for everyone. Seoul stops ask getStationByUid first; only when it fails or is out of
// quota do they read the route copies' CDN URL. Worst case either way: 20 s + 30 s client poll (+ the route copy's 20 s then).
const HEDGE_MS = 2500; // a second request when the first is slow (lib/http.ts)

const routesOf = memo<number, RouteAt[]>(3600_000, id => routesAt(getSql(), id)); // route stops change monthly at most
// The stop's number (re-imported by scripts, barely changes): one DB read per stop per hour per instance, not one per poll.
const stopOf = memo<string, { mobile_no: string | null } | null>(3600_000, async k => {
  const [region, id] = k.split(':');
  const [st] = await getSql()`select mobile_no from stations where region = ${region} and id = ${id}`;
  return (st as { mobile_no: string | null } | undefined) ?? null;
});
// GBIS (10,000/day, screens 9,500): the times first at commute hours, and of routes that pass the stop twice at any hour, kept 20 s;
// seats all day, kept a minute.
const gbisOf = memo<number, Arrival[] | null>(20_000, async id =>
  (await screenQuota.spend('gbis_arrival', 'screen')) ? fetchArrivals(id, process.env.DATA_GO_KR_SERVICE_KEY!, HEDGE_MS) : null);
const seatsOf = memo<number, Arrival[] | null>(60_000, id => gbisOf(id));
// The last 10% of the GBIS share reached so far is for the times of the Gyeonggi stops being looked at (user, 2026-12-26): a row still folded on the
// home (?folded=1) and the seats at Seoul stops go without it then.
const SPARE_SHARE = 0.9;

// BUS_CDN off: 'limited' (quota refused) is returned but never kept, so the next poll asks the quota again.
const keepData = (v: unknown) => v != null && v !== 'limited';
const tagoOf = memo<string, unknown>(20_000, async k => {
  const [city, stop] = k.split(':').map(Number);
  return (await screenQuota.spend('tago_arrival', 'screen')) ? fetchTagoArrivals(city, stop, process.env.DATA_GO_KR_SERVICE_KEY!) : 'limited';
}, keepData);
const seoulStationOf = memo<string, Arrival[] | 'limited' | null>(20_000, async mobileNo =>
  (await screenQuota.spend('seoul_arrival', 'screen')) ? fetchSeoulArrivals(mobileNo, process.env.DATA_GO_KR_SERVICE_KEY!, HEDGE_MS) : 'limited', keepData);

const djOf = memo<string, Arrival[] | 'limited' | null>(20_000, async id =>
  (await screenQuota.spend('dj_arrival', 'screen')) ? fetchDjArrivals(id, process.env.DATA_GO_KR_SERVICE_KEY!, routesOf(Number(id)), HEDGE_MS) : 'limited', keepData);

async function routeCopy(origin: string, routeId: number): Promise<Arrival[] | null> {
  try {
    const r = await fetchHedged(routeArrivalsUrl(origin, String(routeId)), { hedgeMs: HEDGE_MS });
    return r.ok ? ((await r.json()) as { data: Arrival[] }).data : null;
  } catch { return null; }
}

export async function GET(req: Request, { params }: { params: Promise<{ region: string; id: string }> }) {
  const { region, id } = await params;
  if (!isRegion(region) || !/^\d{6,12}$/.test(id)) return Response.json({ error: 'id' }, { status: 400 });
  const st = await stopOf(`${region}:${id}`);
  if (!st) return Response.json({ error: 'id' }, { status: 404 });
  const key = process.env.DATA_GO_KR_SERVICE_KEY!;
  let limited = false;
  const spend = async (api: string) => (await screenQuota.spend(api, 'screen')) || ((limited = true), false);
  const cdn = busCdn();
  // age: how old the oldest upstream answer used here is (memory copies up to 20 s), so screens count minutes from when it was true.
  // shortcut: BUS_CDN on adds the CDN's own wait (Age header) that this can't see; read Age on the client when the switch goes on.
  let oldest = Date.now();
  const seen = <T,>(at: number | undefined, v: T) => { if (at !== undefined && at < oldest) oldest = at; return v; };
  const unlimit = <T,>(v: T | 'limited' | null): T | null => (v === 'limited' ? ((limited = true), null) : v);
  // short: this answer goes without GBIS, unless its copy is already held. A folded row that missed something by it (skipped) says so, and the screen
  // asks again when it is opened. Folded rows show no seats, and at a Seoul stop seats are all GBIS is for.
  // shortcut: BUS_CDN on keeps folded and open answers apart (two URLs), so a busy stop costs up to two calls per 20 s; fine until then.
  const folded = new URL(req.url).searchParams.has('folded');
  const spare = async () => gbisOf.has(Number(id)) || screenQuota.spend('gbis_arrival', 'screen', 0, SPARE_SHARE);
  let short = region === 'gg' && folded && !(await spare()), skipped = false;
  let late = false; // the seats were still on their way when the times went out (the quota's DB sync can be slower than the wait): the screen asks once more
  const seats = async () => { // not seen(): the times aren't GBIS's
    late = true;
    try {
      if (region === 'seoul' ? folded || !(await spare()) : short) { skipped = true; return null; }
      return await seatsOf(Number(id));
    } finally { late = false; }
  };
  const gbis = async (anyHour?: boolean) => { if (!anyHour && !isCommute()) return null; if (short) { skipped = true; return null; } const v = await gbisOf(Number(id)); return seen(gbisOf.at(Number(id)), v); };
  let missed = false; // a TAGO city didn't answer: its routes are left out
  const orMissed = <T,>(v: T | null): T | null => { if (v === null) missed = true; return v; };
  const deps = cdn ? {
    routesAt: routesOf,
    tago: async (city: number) => orMissed((await spend('tago_arrival')) ? await fetchTagoArrivals(city, Number(id), key) : null),
    gbis, seats,
    route: (routeId: number) => routeCopy(new URL(req.url).origin, routeId),
    station: async () => (st.mobile_no && (await spend('seoul_arrival')) ? fetchSeoulArrivals(st.mobile_no.trim(), key, HEDGE_MS) : null),
  } : {
    routesAt: routesOf,
    tago: async (city: number) => { const k = `${city}:${id}`, v = orMissed(unlimit(await tagoOf(k))); return seen(tagoOf.at(k), v); },
    gbis, seats,
    route: async (routeId: number) => { const k = String(routeId), c = unlimit(await seoulRouteCopy(k)); return seen(seoulRouteCopy.at(k), c ? c.data : null); },
    station: async () => { if (!st.mobile_no) return null; const k = st.mobile_no.trim(), v = unlimit(await seoulStationOf(k)); return seen(seoulStationOf.at(k), v); },
    fresh: (routeId: number) => seoulRouteCopy.has(String(routeId)),
  };
  const city = cdn
    ? async () => ((await spend('dj_arrival')) ? fetchDjArrivals(id, key, routesOf(Number(id)), HEDGE_MS) : null)
    : async () => { const v = unlimit(await djOf(id)); return seen(djOf.at(id), v); };
  let data = await (region === 'dj' ? djStop(Number(id), { ...deps, city }) : (region === 'gg' ? ggStop : seoulStop)(Number(id), deps));
  if (short && (missed || !data) && isCommute()) { short = skipped = false; data = await ggStop(Number(id), deps); } // TAGO refused (1 call in 8): GBIS after all, not a row with buses missing
  if (!data && limited) {
    return Response.json({ error: 'quota', message: '오늘 조회 한도에 거의 다 왔어요. 알림은 계속 동작해요.' }, { status: 429, headers: busHeaders('quota', cdn) });
  }
  if (!data) return Response.json({ error: 'upstream', message: '도착정보를 불러오지 못했어요.' }, { status: 502, headers: busHeaders('failed', cdn) });
  const here = new Map((await routesOf(Number(id)).catch(() => [])).map(r => [r.routeId, { tone: busTone(r.routeTp), ...(r.last !== r.seq && { twice: [r.seq, r.last] }) }])); // kept 1 h; no colour is no reason to lose the times
  return Response.json({ arrivals: data.map(a => ({ ...a, ...here.get(a.routeId) })), age: Math.round((Date.now() - oldest) / 1000), ...(folded && skipped ? { short: true } : null), ...(late && !folded ? { late: true } : null) }, { headers: busHeaders('stop', cdn) });
}
