// Loads fast_transfers from 국토교통부 철도역 빠른 환승 정보 (data.go.kr fileData 15151816, CSV, updated yearly). Re-runnable.
// Usage: npm run import-fast-transfers -- <file.csv> [--dry]
import { readFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { matchStation, parseCsv, transfersFromCsv } from '../lib/fast-info.ts';
import { KRIC_TRANSFER_LINES } from '../lib/kric.ts';

const file = process.argv.slice(2).find(a => !a.startsWith('--'));
if (!file) throw new Error('CSV 경로를 주세요: npm run import-fast-transfers -- <file.csv>');
const dry = process.argv.includes('--dry');
const bytes = readFileSync(file);
let text: string;
try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('euc-kr').decode(bytes); } // data.go.kr ships EUC-KR
// Renamed stations the file still writes by the old name.
const ALIASES: Record<string, string> = { 자양: '뚝섬유원지' };

const kricLines = KRIC_TRANSFER_LINES.map(l => l.line); // filled by import-kric-transfers
const transfers = transfersFromCsv(parseCsv(text)).filter(t => !kricLines.includes(t.line));
const sql = getSql();
const stations = (await sql`select name, lines from subway_stations`) as unknown as { name: string; lines: string[] }[];
const rows: (typeof transfers[number] & { name: string })[] = [];
const unmatched = new Set<string>();
for (const t of transfers) {
  const name = matchStation(ALIASES[t.stn] ?? t.stn, t.line, stations);
  if (name) rows.push({ ...t, name }); else unmatched.add(`${t.stn} ${t.line}`);
}
console.log(`쓸 줄 ${rows.length}/${transfers.length} · 역 ${new Set(rows.map(r => r.name)).size}곳`);
if (unmatched.size) console.log(`역에 못 붙은 이름: ${[...unmatched].join(', ')}`);
if (!dry) {
  await sql.begin(async tx => {
    await tx`delete from fast_transfers where line <> all(${kricLines})`;
    await tx`insert into fast_transfers (name, line, end_stn, to_line, to_next, car, door)
      select * from unnest(${rows.map(r => r.name)}::text[], ${rows.map(r => r.line)}::text[], ${rows.map(r => r.end)}::text[],
                           ${rows.map(r => r.toLine)}::text[], ${rows.map(r => r.toNext)}::text[],
                           ${rows.map(r => r.car)}::smallint[], ${rows.map(r => r.door)}::smallint[])`;
  });
  console.log('fast_transfers 저장 끝');
}
await sql.end();
