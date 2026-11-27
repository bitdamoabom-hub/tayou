// Seoul bus stops' names in en/zh/ja → stations.names: 서울 공식 다국어 엑셀 (scripts/data/seoul-stop-names-2026-09.json) first,
// Claude's translations (scripts/data/stop-names-machine/seoul-machine.json) for the rest (lib/stop-names.ts namesFor).
// Dry run by default: prints coverage and misses, writes nothing. --write updates (needs db/048). Re-runnable.
// Usage: npm run import-stop-names [-- --write]
import { readFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { NAME_LANGS, namesFor, pickSeoulNames, type SeoulRow, type StopNames } from '../lib/stop-names.ts';

const write = process.argv.includes('--write');
const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const xlsx = pickSeoulNames(json('./data/seoul-stop-names-2026-09.json') as SeoulRow[]);
const machine = json('./data/stop-names-machine/seoul-machine.json') as Record<string, Partial<Record<'en' | 'zh' | 'ja', string>>>;

const sql = getSql();
const stops = await sql<{ id: string; name: string; toward: string | null }[]>`
  select id::text, name, toward from stations where region = 'seoul' and not hidden`;

const byName = new Map<string, StopNames | null>();
for (const s of stops) if (!byName.has(s.name)) byName.set(s.name, namesFor(s.name, xlsx, machine));
const pct = (n: number, d: number) => `${n.toLocaleString()} / ${d.toLocaleString()} (${((100 * n) / d).toFixed(1)}%)`;

console.log(`서울 정류장 ${stops.length.toLocaleString()}곳, 이름 ${byName.size.toLocaleString()}개`);
for (const l of NAME_LANGS) {
  const xs = stops.filter(s => byName.get(s.name)?.src?.[l] === 'seoul-xlsx').length;
  const ms = stops.filter(s => byName.get(s.name)?.src?.[l] === 'machine').length;
  console.log(`  ${l}: 엑셀 ${pct(xs, stops.length)}, 기계 ${pct(ms, stops.length)}, 없음 ${pct(stops.length - xs - ms, stops.length)}`);
}
const missed = [...byName].filter(([, n]) => !n).map(([k]) => k);
console.log(`번역 없는 이름 ${missed.length}개${missed.length ? ': ' + missed.slice(0, 20).join(', ') : ''}`);
// "→ 다음 정류장" is shown in the same language, so it needs a name too (looked up by name at display time).
const toward = stops.filter(s => s.toward);
console.log(`다음 정류장(toward) 번역 있음: ${pct(toward.filter(s => byName.get(s.toward!) ?? namesFor(s.toward!, xlsx, machine)).length, toward.length)}`);

if (!write) {
  console.log('dry run: 아무것도 안 썼어요 (쓰려면 -- --write)');
} else {
  const rows = stops.map(s => [s.id, byName.get(s.name)] as const).filter((r): r is readonly [string, StopNames] => !!r[1]);
  await sql.begin(async tx => {
    for (let i = 0; i < rows.length; i += 2000) {
      const c = rows.slice(i, i + 2000);
      await tx`update stations s set names = t.names::jsonb
        from unnest(${c.map(r => r[0])}::bigint[], ${c.map(r => JSON.stringify(r[1]))}::text[]) as t(id, names)
        where s.region = 'seoul' and s.id = t.id`;
    }
  });
  console.log(`${rows.length.toLocaleString()}곳에 이름 넣었어요`);
}
await sql.end();
