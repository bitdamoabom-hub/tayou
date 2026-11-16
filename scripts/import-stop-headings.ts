// Re-runnable: every Seoul and Gyeonggi route's ordered stops → stations.heading / toward (lib/stop-heading.ts).
// Route stop lists are cached in .cache/route-stops.json, so each run only fetches what's missing.
// data.go.kr answers 429 when called too fast, and can keep refusing for a few minutes after a burst: routes are fetched
// one at a time, and a run stops early on a lasting refusal. Run it again later to fetch the rest.
// Usage: npm run import-stop-headings   ·  DRY=1 LIMIT=20 to try a few routes per region without writing.
import fs from 'node:fs';
import { countCall, getSql } from '../lib/db.ts';
import { stopHeadings, type RouteStop } from '../lib/stop-heading.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
const DRY = process.env.DRY === '1', LIMIT = Number(process.env.LIMIT) || Infinity;
const SEOUL = 'http://ws.bus.go.kr/api/rest/busRouteInfo', GG = 'https://apis.data.go.kr/6410000/busrouteservice/v2';
const GG_KEYWORDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'M', 'G', 'N']; // the list API needs a keyword
const CACHE = '.cache/route-stops.json';
const list = (v: unknown) => [v ?? []].flat() as any[];

const cache: Record<string, RouteStop[]> = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const save = () => { fs.mkdirSync('.cache', { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(cache)); };

/** null = still refused (429 or error) after a few tries. */
async function json(url: string): Promise<any | null> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(url);
      if (r.ok) return JSON.parse(await r.text());
    } catch { /* network: retry */ }
    await new Promise(r => setTimeout(r, attempt * 1500));
  }
  return null;
}

/** Fetches uncached routes one at a time until `max` calls or a lasting refusal. Returns the calls made. */
async function fill(prefix: string, ids: string[], max: number, stopsOf: (id: string) => Promise<RouteStop[] | null>): Promise<number> {
  const todo = ids.filter(id => !cache[`${prefix}:${id}`]).slice(0, max);
  let calls = 0;
  for (const id of todo) {
    const stops = await stopsOf(id);
    calls++;
    if (!stops) { console.log(`  ${prefix}: 막힘 (${calls - 1}개 받음) — 나중에 다시 실행하세요`); break; }
    cache[`${prefix}:${id}`] = stops;
    if (calls % 100 === 0) { save(); console.log(`  ${prefix}: ${calls}/${todo.length}`); }
  }
  save();
  return calls;
}

const seoulIds = list((await json(`${SEOUL}/getBusRouteList?serviceKey=${KEY}&strSrch=&resultType=json`))?.msgBody?.itemList)
  .map(r => String(r.busRouteId)).slice(0, LIMIT);
const seoulCalls = await fill('seoul', seoulIds, Infinity, async id => {
  const d = await json(`${SEOUL}/getStaionByRoute?serviceKey=${KEY}&busRouteId=${id}&resultType=json`);
  return d && list(d.msgBody?.itemList).sort((a, b) => Number(a.seq) - Number(b.seq))
    .map(s => ({ id: String(s.station), name: String(s.stationNm), lat: Number(s.gpsY), lng: Number(s.gpsX) }));
});

const ggSet = new Set<string>();
for (const kw of GG_KEYWORDS) {
  list((await json(`${GG}/getBusRouteListv2?serviceKey=${KEY}&format=json&keyword=${kw}`))?.response?.msgBody?.busRouteList)
    .forEach(r => ggSet.add(String(r.routeId)));
}
const ggIds = [...ggSet].slice(0, LIMIT);
const ggCalls = await fill('gg', ggIds, Infinity, async id => {
  const d = await json(`${GG}/getBusRouteStationListv2?serviceKey=${KEY}&format=json&routeId=${id}`);
  return d && list(d.response?.msgBody?.busRouteStationList).sort((a, b) => Number(a.stationSeq) - Number(b.stationSeq))
    .map(s => ({ id: String(s.stationId), name: String(s.stationName), lat: Number(s.y), lng: Number(s.x) }));
});

const routes = [...seoulIds.map(id => cache[`seoul:${id}`]), ...ggIds.map(id => cache[`gg:${id}`])].filter(Boolean);
const left = { seoul: seoulIds.filter(id => !cache[`seoul:${id}`]).length, gg: ggIds.filter(id => !cache[`gg:${id}`]).length };
const headings = stopHeadings(routes.map(r => r.filter(s => s.lat && s.lng)));
console.log(`노선 ${routes.length}개로 정류장 ${headings.size}개 방향 계산. 남은 노선: 서울 ${left.seoul}, 경기 ${left.gg}`);

const sql = getSql();
try {
  await countCall(sql, 'seoul_route', seoulCalls + 1);
  await countCall(sql, 'gbis_route', ggCalls + GG_KEYWORDS.length);
  if (DRY) {
    console.log('DRY: 저장 안 함. 예시:', [...headings].slice(0, 5));
  } else {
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
    const [{ n }] = await sql`select count(*)::int as n from stations where not hidden and heading is null and name not like '%(미정차)%'`;
    console.log(`끝: ${updated}개 정류장에 방향 저장, 보이는 정류장 중 방향 없는 것 ${n}개`);
  }
} finally { await sql.end(); }
