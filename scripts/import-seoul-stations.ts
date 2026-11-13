// One-off: load Seoul bus stops by sweeping a grid with getStationByPos (radius max 2000m). Re-runnable.
// Usage: npm run import-seoul-stations
import { getSql } from '../lib/db.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!; // already URL-encoded
const sql = getSql();

// Seoul bbox. A 2km circle covers a square of side ~2.8km, so step 0.025° lat (~2.8km) / 0.031° lng (~2.7km).
const LAT = [37.42, 37.71], LNG = [126.76, 127.19], DLAT = 0.025, DLNG = 0.031;

async function byPos(lng: number, lat: number): Promise<any[]> {
  for (let attempt = 1; ; attempt++) {
    const url = `http://ws.bus.go.kr/api/rest/stationinfo/getStationByPos?serviceKey=${KEY}&tmX=${lng}&tmY=${lat}&radius=2000&resultType=json`;
    let j: any = null;
    try { j = JSON.parse(await (await fetch(url)).text()); } catch {}
    const code = j?.msgHeader?.headerCd;
    if (code === '4') return [];
    if (code === '0') return [j.msgBody?.itemList ?? []].flat();
    if (attempt >= 5) throw new Error(`getStationByPos ${lng},${lat}: ${JSON.stringify(j?.msgHeader)}`);
    await new Promise(r => setTimeout(r, attempt * 3000));
  }
}

const all = new Map<string, any>();
let calls = 0;
for (let lat = LAT[0]; lat <= LAT[1] + 1e-9; lat += DLAT) {
  for (let lng = LNG[0]; lng <= LNG[1] + 1e-9; lng += DLNG) {
    for (const s of await byPos(+lng.toFixed(4), +lat.toFixed(4))) {
      if (/^\d{5}$/.test(s.arsId) && s.gpsX && s.gpsY) all.set(String(s.stationId), s);
    }
    calls++;
  }
  console.log(`위도 ${lat.toFixed(3)} 완료 (호출 ${calls}, 정류장 ${all.size})`);
}

const rows = [...all.values()];
for (let i = 0; i < rows.length; i += 1000) {
  const chunk = rows.slice(i, i + 1000);
  await sql`
    insert into stations (region, id, name, mobile_no, geom)
    select 'seoul', id, name, no, st_setsrid(st_makepoint(lng, lat), 4326)::geography
    from unnest(${chunk.map(s => s.stationId)}::bigint[], ${chunk.map(s => s.stationNm)}::text[], ${chunk.map(s => s.arsId)}::text[],
                ${chunk.map(s => Number(s.gpsX))}::float8[], ${chunk.map(s => Number(s.gpsY))}::float8[]) as t(id, name, no, lng, lat)
    on conflict (region, id) do update set name = excluded.name, mobile_no = excluded.mobile_no, geom = excluded.geom`;
}

// shortcut: hides any Gyeonggi stop within 30m of a Seoul stop; opposite-side stops on narrow roads may be hidden too.
const hidden = await sql`
  update stations g set hidden = true
  where g.region = 'gg' and not g.hidden
    and exists (select 1 from stations s where s.region = 'seoul' and st_dwithin(s.geom, g.geom, 30))
  returning g.id`;
console.log(`끝: 서울 ${rows.length}개, 호출 ${calls}회, 겹쳐서 숨긴 경기 정류장 ${hidden.length}개`);
