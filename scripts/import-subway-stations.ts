// Loads subway_stations from 서울시 역사마스터 + the real-time API's station names. Re-runnable.
// Uses 3 calls of the real-time key's daily quota (master 1 + ALL arrivals 2). Usage: npm run import-subway-stations
import { getSql } from '../lib/db.ts';
import { buildStations, fixMaster, type SubwayStationRow } from '../lib/subway-stations.ts';

const KEY = process.env.SEOUL_SUBWAY_ARRIVAL_KEY!;
const sql = getSql();

// Real-time name → 역사마스터 name, where matchKey can't pair them.
const ALIASES: Record<string, string> = { '응암순환(상선)': '응암', '세종왕릉': '세종대왕릉', '신도림지선': '신도림' };
// Stations the real-time API has but 역사마스터 doesn't (yet). Coordinates from Kakao keyword search (category SW8), 2026-11-15.
const EXTRA: SubwayStationRow[] = [
  { name: '시우', apiName: '시우', lines: ['서해선'], realtime: true, lat: 37.313164, lng: 126.795742 },
  { name: '운정중앙', apiName: '운정중앙', lines: ['수도권 광역급행철도'], realtime: true, lat: 37.716127, lng: 126.728145 },
  { name: '한국항공대', apiName: '한국항공대', lines: ['경의중앙선'], realtime: true, lat: 37.602973, lng: 126.868322 },
];

async function json(url: string): Promise<any> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url.replace(KEY, '…')}`);
  return r.json();
}

const master = (await json(`http://openapi.seoul.go.kr:8088/${KEY}/json/subwayStationMaster/1/1000/`)).subwayStationMaster?.row;
if (!Array.isArray(master) || master.length < 700) throw new Error(`역사마스터 응답 이상: ${master?.length}줄`);
const live: any[] = [];
for (const range of ['0/1000', '1000/1999']) live.push(...((await json(`http://swopenapi.seoul.go.kr/api/subway/${KEY}/json/realtimeStationArrival/${range}/ALL`)).realtimeArrivalList ?? []));

const { rows, unmatched } = buildStations(master.map(fixMaster), live.map(r => r.statnNm), ALIASES);
const all = [...rows, ...EXTRA.filter(e => !rows.some(r => r.name === e.name))];

await sql`
  insert into subway_stations (name, api_name, lines, realtime, geom)
  select name, api_name, string_to_array(lines, '|'), realtime, st_setsrid(st_makepoint(lng, lat), 4326)::geography
  from unnest(${all.map(s => s.name)}::text[], ${all.map(s => s.apiName)}::text[], ${all.map(s => s.lines.join('|'))}::text[],
              ${all.map(s => s.realtime)}::boolean[], ${all.map(s => s.lng)}::float8[], ${all.map(s => s.lat)}::float8[]) as t(name, api_name, lines, realtime, lng, lat)
  on conflict (name) do update set api_name = excluded.api_name, lines = excluded.lines, realtime = excluded.realtime, geom = excluded.geom`;
// Stations no longer in the sources (renamed or merged); a favorited one stays so the favorite isn't lost.
const gone = await sql`delete from subway_stations where name <> all(${all.map(s => s.name)}::text[])
  and name not in (select name from subway_favorites) returning name`;
if (gone.length) console.log(`지운 역: ${gone.map(r => r.name).join(', ')}`);

const left = unmatched.filter(n => !EXTRA.some(e => e.apiName === n));
console.log(`끝: 역 ${all.length}개 (실시간 지원 ${all.filter(s => s.realtime).length}개), 실시간 줄 ${live.length}개`);
console.log(left.length ? `역에 붙지 못한 실시간 이름 (별칭/EXTRA 확인): ${left.join(', ')}` : '실시간 이름이 모두 역에 붙었어요.');
await sql.end();
