// Loads 서울시 관광 명소 (열린데이터 TbVwAttractions: ~525 places × 5 languages) and 관광 자연 (TbVwNature: 160 places, parks,
// mountains, 한강공원, night views — added 2026-11-29, user) into `attractions` with coordinates from Kakao
// (Seoul address in Korean, else the Korean then English name; a name hit must be in Seoul). ~600–1,200 Kakao Local calls.
// Re-runnable: replaces the whole table. Run when the data changes (rarely). Needs db/046. Usage: npm run import-attractions
import { getSql } from '../lib/db.ts';
import { readFileSync } from 'node:fs';
import { fillMissing, geocodeQueries, toRows, type RawAttraction } from '../lib/attractions.ts';

const KEY = process.env.SEOUL_OPENAPI_KEY, KAKAO = process.env.KAKAO_REST_API_KEY;
if (!KEY || !KAKAO) throw new Error('.env에 SEOUL_OPENAPI_KEY와 KAKAO_REST_API_KEY가 필요해요');
const PAGE = 1000;

const raw: RawAttraction[] = [];
for (const svc of ['TbVwAttractions', 'TbVwNature']) // a place in both (17 on 11-29) is one place: same code, kept once
  for (let s = 1, total = Infinity; s <= total; s += PAGE) {
    const j = (await (await fetch(`http://openapi.seoul.go.kr:8088/${KEY}/json/${svc}/${s}/${s + PAGE - 1}/`)).json())[svc];
    if (j?.RESULT?.CODE !== 'INFO-000') throw new Error(`${svc} API: ${JSON.stringify(j?.RESULT ?? j)}`);
    total = j.list_total_count;
    raw.push(...j.row.map((r: RawAttraction) => ({ ...r, TAG: r.TAG ?? '' }))); // 자연 has no TAG
  }

const kakao = async (kind: 'address' | 'keyword', q: string): Promise<{ lng: number; lat: number } | null> => {
  const r = await fetch(`https://dapi.kakao.com/v2/local/search/${kind}.json?${new URLSearchParams({ query: q, size: '1' })}`, { headers: { Authorization: `KakaoAK ${KAKAO}` } });
  if (!r.ok) throw new Error(`kakao ${kind} ${r.status}`);
  const d = (await r.json()).documents?.[0];
  if (!d || (kind === 'keyword' && !String(d.address_name ?? '').startsWith('서울'))) return null; // another city's 같은 이름
  return { lng: Number(d.x), lat: Number(d.y) };
};

const { _why, ...fill } = JSON.parse(readFileSync(new URL('./data/attraction-fill.json', import.meta.url), 'utf8'));
const places = fillMissing(toRows(raw), fill); // languages the API left out (23 자연 places on 11-29)
const missed: string[] = [];
const rows: Record<string, string | number | null>[] = [];
for (const [, list] of places) {
  let at: { lng: number; lat: number } | null = null;
  for (const g of geocodeQueries(list)) if ((at = await kakao(g.kind, g.q))) break;
  if (!at) missed.push(list.find(r => r.lang === 'ko')?.name ?? list[0].name);
  for (const r of list) rows.push({ code: r.code, lang: r.lang, name: r.name, addr: r.addr, use_time: r.useTime, closed: r.closed,
    subway_info: r.subwayInfo, tags: r.tags, url: r.url, lng: at?.lng ?? null, lat: at?.lat ?? null });
}

const sql = getSql();
await sql.begin(async tx => {
  await tx`delete from attractions`;
  for (let i = 0; i < rows.length; i += 500) await tx`insert into attractions ${tx(rows.slice(i, i + 500))} on conflict (code, lang) do nothing`;
});
console.log(`장소 ${places.size}곳 (${rows.length}행), 좌표 찾음 ${places.size - missed.length}, 못 찾음 ${missed.length}`);
if (missed.length) console.log(`못 찾은 곳: ${missed.join(', ')}`);
await sql.end();
