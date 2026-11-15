// Loads fast_exits from 서울교통공사 빠른하차정보 (data.go.kr, DATA_GO_KR_SERVICE_KEY). Re-runnable; ~3 calls.
// Usage: npm run import-fast-exits (add -- --dry to only print what would be written)
import { getSql } from '../lib/db.ts';
import { exitsFromApi, fastExitUrl, matchStation } from '../lib/fast-info.ts';

const KEY = process.env.DATA_GO_KR_SERVICE_KEY!;
// Renamed stations the API still sends by the old (or new) name.
const ALIASES: Record<string, string> = { 자양: '뚝섬유원지' };
const dry = process.argv.includes('--dry');
const sql = getSql();

const items: unknown[] = [];
for (let page = 1; ; page++) {
  const r = await fetch(fastExitUrl(KEY, page));
  if (!r.ok) throw new Error(`빠른하차 ${r.status} (page ${page})`);
  const body = (await r.json())?.response?.body;
  const got = body?.items?.item;
  if (!Array.isArray(got)) throw new Error(`빠른하차 응답 이상 (page ${page})`);
  items.push(...got);
  if (items.length >= Number(body.totalCount) || !got.length) break;
}
const exits = exitsFromApi(items);
const stations = (await sql`select name, lines from subway_stations`) as unknown as { name: string; lines: string[] }[];
const rows: (typeof exits[number] & { name: string })[] = [];
const unmatched = new Set<string>();
for (const e of exits) {
  const name = matchStation(ALIASES[e.stn] ?? e.stn, e.line, stations);
  if (name) rows.push({ ...e, name }); else unmatched.add(`${e.stn} ${e.line}`);
}
console.log(`받은 줄 ${items.length} · 쓸 줄 ${rows.length} · 역 ${new Set(rows.map(r => r.name)).size}곳`);
if (unmatched.size) console.log(`역에 못 붙은 이름: ${[...unmatched].join(', ')}`);
if (!dry) {
  await sql.begin(async tx => {
    await tx`delete from fast_exits`;
    await tx`insert into fast_exits (name, line, toward, facility, car, door)
      select * from unnest(${rows.map(r => r.name)}::text[], ${rows.map(r => r.line)}::text[], ${rows.map(r => r.toward)}::text[],
                           ${rows.map(r => r.facility)}::text[], ${rows.map(r => r.car)}::smallint[], ${rows.map(r => r.door)}::smallint[])`;
  });
  console.log('fast_exits 저장 끝');
}
await sql.end();
