// 빠른 환승 doors for the lines the 국토부 file misses (인천1·2호선, 의정부경전철) from 레일포털 stationTransferInfo → fast_transfers.
// Replaces only those lines' rows (import-fast-transfers leaves them alone). ~80 calls. Re-run when the portal updates.
// Usage: npm run import-kric-transfers [-- --dry]
import { getSql } from '../lib/db.ts';
import { KRIC_TRANSFER_LINES, kricCall, transfersFromKric, type KricStation, type KricTransfer } from '../lib/kric.ts';
import { matchStation, type FastTransfer } from '../lib/fast-info.ts';

const KEY = process.env.KRIC_SERVICE_KEY;
if (!KEY) throw new Error('KRIC_SERVICE_KEY 없음 (.env)');
const dry = process.argv.includes('--dry');
const sql = getSql();
const stations = (await sql`select name, lines from subway_stations`) as unknown as { name: string; lines: string[] }[];

const rows: (FastTransfer & { name: string })[] = [];
for (const l of KRIC_TRANSFER_LINES) {
  const line = await kricCall<KricStation>(KEY, 'stationInfo', { railOprIsttCd: l.op, lnCd: l.ln }); // in line order
  const [first, last] = [line[0]?.stinNm, line.at(-1)?.stinNm];
  if (!first || !last) throw new Error(`${l.line}: 역 목록 없음`);
  let kept = 0, dropped: string[] = [];
  for (const s of line) {
    const got = await kricCall<KricTransfer>(KEY, 'stationTransferInfo', { railOprIsttCd: l.op, lnCd: l.ln, stinCd: s.stinCd });
    if (!got.length) continue;
    const ts = transfersFromKric(got, s.stinNm, l.line, l.cars, first, last);
    const name = matchStation(s.stinNm, l.line, stations);
    if (!ts.length || !name) { dropped.push(s.stinNm); continue; }
    rows.push(...ts.map(t => ({ ...t, name })));
    kept++;
  }
  console.log(`${l.line} (${first} ↔ ${last}): ${kept}역${dropped.length ? ` · 방향을 못 정해 뺀 역: ${dropped.join(', ')}` : ''}`);
}
for (const r of rows) console.log(`  ${r.name} ${r.line} [${r.end}] ${r.car}-${r.door} → ${r.toLine} ${r.toNext}`);
if (!dry) {
  await sql.begin(async tx => {
    await tx`delete from fast_transfers where line = any(${KRIC_TRANSFER_LINES.map(l => l.line)})`;
    if (rows.length) await tx`insert into fast_transfers (name, line, end_stn, to_line, to_next, car, door)
      select * from unnest(${rows.map(r => r.name)}::text[], ${rows.map(r => r.line)}::text[], ${rows.map(r => r.end)}::text[],
                           ${rows.map(r => r.toLine)}::text[], ${rows.map(r => r.toNext)}::text[],
                           ${rows.map(r => r.car)}::smallint[], ${rows.map(r => r.door)}::smallint[])`;
  });
  console.log(`fast_transfers 저장 끝 (${rows.length}줄)`);
}
await sql.end();
