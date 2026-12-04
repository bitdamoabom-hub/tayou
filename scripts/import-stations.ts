// Load every Gyeonggi or Daejeon bus stop (TAGO) into `stations`. Re-runnable (upsert).
// Usage: npm run import-stations [-- dj]
import { getSql } from '../lib/db.ts';
import { DJ_CITY, fromTagoId, isDaejeonId, type Region } from '../lib/region.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
const TAGO = 'https://apis.data.go.kr/1613000/BusSttnInfoInqireService';
const sql = getSql();
const region: Region = process.argv[2] === 'dj' ? 'dj' : 'gg';

async function tago(path: string, params: string) {
  // TAGO sometimes answers "가용한 세션이 존재하지 않습니다 (30/30)" when busy: back off and retry.
  for (let attempt = 1; ; attempt++) {
    const text = await (await fetch(`${TAGO}/${path}?serviceKey=${KEY}&_type=json&${params}`)).text();
    let j: any = null;
    try { j = JSON.parse(text); } catch {}
    if (j?.response?.header?.resultCode === '00') {
      const item = j.response.body.items?.item ?? [];
      return { items: Array.isArray(item) ? item : [item], total: Number(j.response.body.totalCount ?? 0) };
    }
    if (attempt >= 6) throw new Error(`${path} ${params}: ${text.slice(0, 200)}`);
    await new Promise(r => setTimeout(r, attempt * 3000));
  }
}

const { items: cities } = await tago('getCtyCodeList', '');
const mine = cities.filter((c: any) => (region === 'dj' ? Number(c.citycode) === DJ_CITY : String(c.citycode).startsWith('31')));
console.log(`${region} 도시 ${mine.length}곳`);

let total = 0;
for (const c of mine) {
  for (let page = 1; ; page++) {
    const { items, total: cityTotal } = await tago('getSttnNoList', `cityCode=${c.citycode}&numOfRows=1000&pageNo=${page}`);
    const rows = items.filter((s: any) => fromTagoId(s.nodeid) && isDaejeonId(fromTagoId(s.nodeid)) === (region === 'dj') && s.gpslati && s.gpslong);
    if (rows.length) {
      await sql`
        insert into stations (region, id, name, mobile_no, geom)
        select ${region}, id, name, no, st_setsrid(st_makepoint(lng, lat), 4326)::geography
        from unnest(${rows.map((s: any) => fromTagoId(s.nodeid))}::bigint[], ${rows.map((s: any) => s.nodenm)}::text[],
                    ${rows.map((s: any) => (s.nodeno ? String(s.nodeno).padStart(5, '0') : null))}::text[],
                    ${rows.map((s: any) => s.gpslong)}::float8[], ${rows.map((s: any) => s.gpslati)}::float8[])
             as t(id, name, no, lng, lat)
        on conflict (region, id) do update set name = excluded.name, mobile_no = excluded.mobile_no, geom = excluded.geom`;
    }
    total += rows.length;
    if (page * 1000 >= cityTotal) break;
  }
  console.log(`${c.cityname} 완료 (누적 ${total})`);
}
console.log(`끝: ${total}개`);
