// 레일포털 station names (en/zh/ja) and station toilets → lib/station-names.json, lib/subway-toilets.json (KRIC_SERVICE_KEY).
// Static data: re-run when stations open or the portal updates. ~30 calls for names + one toilet call per station (~800).
// Usage: npm run import-kric-stations
import fs from 'node:fs';
import { KRIC_LINES, namesFromStations, toiletsFromRows, type KricStation, type KricToilet, type Toilet } from '../lib/kric.ts';
import { matchKey } from '../lib/subway-stations.ts';

const KEY = process.env.KRIC_SERVICE_KEY;
if (!KEY) throw new Error('KRIC_SERVICE_KEY 없음 (.env)');

async function call<T>(op: string, q: Record<string, string>): Promise<T[]> {
  const url = `https://openapi.kric.go.kr/openapi/convenientInfo/${op}?${new URLSearchParams({ serviceKey: KEY!, format: 'json', ...q })}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const j = await r.json();
      if (j?.header?.resultCode === '03') return []; // no data
      if (j?.header?.resultCode !== '00') throw new Error(`${op} ${JSON.stringify(q)} → ${j?.header?.resultCode} ${j?.header?.resultMsg}`);
      return j.body ?? [];
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise(res => setTimeout(res, 1000 * (attempt + 1)));
    }
  }
}

const stations: (KricStation & { line: string })[] = [];
for (const l of KRIC_LINES) {
  const rows = await call<KricStation>('stationInfo', { railOprIsttCd: l.op, lnCd: l.ln });
  console.log(`${l.op} ${l.ln} ${l.line}: ${rows.length}역`);
  stations.push(...rows.map(r => ({ ...r, line: l.line })));
}
const names = namesFromStations(stations);

const toilets: Record<string, Toilet[]> = {};
let next = 0, done = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < stations.length) {
    const s = stations[next++];
    const rows = await call<KricToilet>('stationToilet', { railOprIsttCd: s.railOprIsttCd, lnCd: s.lnCd, stinCd: s.stinCd });
    if (rows.length) (toilets[matchKey(s.stinNm)] ??= []).push(...toiletsFromRows(rows, s.line));
    if (++done % 100 === 0) console.log(`화장실 ${done}/${stations.length}`);
  }
}));

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'ko')));
fs.writeFileSync('lib/station-names.json', JSON.stringify(sorted(names)) + '\n');
fs.writeFileSync('lib/subway-toilets.json', JSON.stringify(sorted(toilets)) + '\n');
console.log(`역 이름 ${Object.keys(names).length}곳 · 화장실 있는 역 ${Object.keys(toilets).length}곳 (${Object.values(toilets).flat().length}곳) 저장`);
