// One-off (re-runnable): every Seoul and Gyeonggi route's ordered stops → stations.heading / toward (lib/stop-heading.ts).
// ~1,360 Seoul + ~3,050 Gyeonggi calls on the route APIs (10,000/day each).
// Usage: npm run import-stop-headings   ·  DRY=1 LIMIT=20 to try a few routes per region without writing.
import { countCall, getSql } from '../lib/db.ts';
import { stopHeadings, type RouteStop } from '../lib/stop-heading.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
const DRY = process.env.DRY === '1', LIMIT = Number(process.env.LIMIT) || Infinity;
const SEOUL = 'http://ws.bus.go.kr/api/rest/busRouteInfo', GG = 'https://apis.data.go.kr/6410000/busrouteservice/v2';
const GG_KEYWORDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'M', 'G', 'N']; // the list API needs a keyword
const PARALLEL = 4;
const list = (v: unknown) => [v ?? []].flat() as any[];

async function json(url: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    try { return JSON.parse(await (await fetch(url)).text()); } catch (e) {
      if (attempt >= 4) throw new Error(`${url.replace(KEY, '…')}: ${(e as Error).message}`);
      await new Promise(r => setTimeout(r, attempt * 3000));
    }
  }
}

async function inBatches<T, R>(items: T[], f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += PARALLEL) {
    out.push(...await Promise.all(items.slice(i, i + PARALLEL).map(f)));
    if (i % 200 === 0) console.log(`  ${i}/${items.length}`);
  }
  return out;
}

async function seoulRoutes(): Promise<RouteStop[][]> {
  const ids = list((await json(`${SEOUL}/getBusRouteList?serviceKey=${KEY}&strSrch=&resultType=json`)).msgBody?.itemList)
    .map(r => String(r.busRouteId)).slice(0, LIMIT);
  console.log(`서울 노선 ${ids.length}개`);
  return inBatches(ids, async id => list((await json(`${SEOUL}/getStaionByRoute?serviceKey=${KEY}&busRouteId=${id}&resultType=json`)).msgBody?.itemList)
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map(s => ({ id: String(s.station), name: String(s.stationNm), lat: Number(s.gpsY), lng: Number(s.gpsX) })));
}

async function ggRoutes(): Promise<RouteStop[][]> {
  const ids = new Set<string>();
  for (const kw of GG_KEYWORDS) {
    list((await json(`${GG}/getBusRouteListv2?serviceKey=${KEY}&format=json&keyword=${kw}`)).response?.msgBody?.busRouteList)
      .forEach(r => ids.add(String(r.routeId)));
  }
  const pick = [...ids].slice(0, LIMIT);
  console.log(`경기 노선 ${pick.length}개`);
  return inBatches(pick, async id => list((await json(`${GG}/getBusRouteStationListv2?serviceKey=${KEY}&format=json&routeId=${id}`)).response?.msgBody?.busRouteStationList)
    .sort((a, b) => Number(a.stationSeq) - Number(b.stationSeq))
    .map(s => ({ id: String(s.stationId), name: String(s.stationName), lat: Number(s.y), lng: Number(s.x) })));
}

const seoul = await seoulRoutes();
const gg = await ggRoutes();
const headings = stopHeadings([...seoul, ...gg].map(r => r.filter(s => s.lat && s.lng)));
console.log(`방향을 정한 정류장 ${headings.size}개 (서울 노선 ${seoul.length}, 경기 노선 ${gg.length})`);

const sql = getSql();
try {
  if (DRY) {
    const ids = [...headings.keys()];
    const known = await sql`select count(*)::int as n from stations where id = any(${ids}::bigint[])`;
    console.log(`DRY: 우리 정류장과 맞는 것 ${known[0].n}개. 예시:`, ids.slice(0, 5).map(id => [id, headings.get(id)]));
  } else {
    await countCall(sql, 'seoul_route', seoul.length + 1);
    await countCall(sql, 'gbis_route', gg.length + GG_KEYWORDS.length);
    const rows = [...headings];
    let updated = 0;
    for (let i = 0; i < rows.length; i += 2000) {
      const c = rows.slice(i, i + 2000);
      const r = await sql`
        update stations s set heading = t.heading, toward = t.toward
        from unnest(${c.map(([id]) => id)}::bigint[], ${c.map(([, h]) => h.heading)}::smallint[], ${c.map(([, h]) => h.toward)}::text[]) as t(id, heading, toward)
        where s.id = t.id`;
      updated += r.count;
    }
    const [{ n }] = await sql`select count(*)::int as n from stations where not hidden and heading is null`;
    console.log(`끝: ${updated}개 정류장에 방향 저장, 보이는 정류장 중 방향 없는 것 ${n}개`);
  }
} finally { await sql.end(); }
