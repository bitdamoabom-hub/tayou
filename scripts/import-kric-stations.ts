// 레일포털 station names (en/zh/ja), station toilets and lockers → lib/station-names.json, lib/subway-toilets.json, lib/subway-lockers.json (KRIC_SERVICE_KEY).
// Static data: re-run when stations open or the portal updates. ~30 calls for names + one toilet and one locker call per station (~1,600).
// Usage: npm run import-kric-stations · npm run import-kric-stations -- dj: only 대전 1호선's toilets and lockers, the rest of the files kept
import fs from 'node:fs';
import { KRIC_LINES, kricCall, lockersFromRows, namesFromStations, toiletsFromRows, type KricLocker, type KricStation, type KricToilet, type Locker, type Toilet } from '../lib/kric.ts';
import { DJ1_LINE, DJ1_STATIONS } from '../lib/daejeon-subway.ts';
import { matchKey } from '../lib/subway-stations.ts';

const KEY = process.env.KRIC_SERVICE_KEY;
if (!KEY) throw new Error('KRIC_SERVICE_KEY 없음 (.env)');

const call = <T>(op: string, q: Record<string, string>) => kricCall<T>(KEY!, op, q);

const stations: (KricStation & { line: string })[] = [];
const DJ = process.argv[2] === 'dj';
for (const l of KRIC_LINES.filter(x => !DJ || x.line === DJ1_LINE)) {
  const rows = await call<KricStation>('stationInfo', { railOprIsttCd: l.op, lnCd: l.ln });
  console.log(`${l.op} ${l.ln} ${l.line}: ${rows.length}역`);
  // 대전: our own names (시청 is 시청(대전)); the portal's codes are in our order
  stations.push(...rows.map(r => ({ ...r, line: l.line, ...(l.line === DJ1_LINE && { stinNm: DJ1_STATIONS[Number(r.stinCd) - 1].name }) })));
}
const names = namesFromStations(stations.filter(s => s.line !== DJ1_LINE)); // Korean only there
const kept = <T>(file: string): Record<string, T> => (DJ ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});

const toilets = kept<Toilet[]>('lib/subway-toilets.json'), lockers = kept<Locker[]>('lib/subway-lockers.json');
if (DJ) for (const s of DJ1_STATIONS) { delete toilets[matchKey(s.name)]; delete lockers[matchKey(s.name)]; }
let next = 0, done = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < stations.length) {
    const s = stations[next++];
    const rows = await call<KricToilet>('stationToilet', { railOprIsttCd: s.railOprIsttCd, lnCd: s.lnCd, stinCd: s.stinCd });
    if (rows.length) (toilets[matchKey(s.stinNm)] ??= []).push(...toiletsFromRows(rows, s.line));
    const lk = await call<KricLocker>('stationLocker', { railOprIsttCd: s.railOprIsttCd, lnCd: s.lnCd, stinCd: s.stinCd });
    if (lk.length) (lockers[matchKey(s.stinNm)] ??= []).push(...lockersFromRows(lk, s.line));
    if (++done % 100 === 0) console.log(`화장실·보관함 ${done}/${stations.length}`);
  }
}));

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'ko')));
if (!DJ) fs.writeFileSync('lib/station-names.json', JSON.stringify(sorted(names)) + '\n');
fs.writeFileSync('lib/subway-toilets.json', JSON.stringify(sorted(toilets)) + '\n');
fs.writeFileSync('lib/subway-lockers.json', JSON.stringify(sorted(lockers)) + '\n');
console.log(`역 이름 ${Object.keys(names).length}곳 · 화장실 있는 역 ${Object.keys(toilets).length}곳 (${Object.values(toilets).flat().length}곳) · 보관함 있는 역 ${Object.keys(lockers).length}곳 (${Object.values(lockers).flat().length}곳) 저장`);
