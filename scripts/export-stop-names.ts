// stations.names → public/stop-names/<lang>.<hash>.json ({koKey(Korean name): translation}, ~115KB brotli each) and
// lib/stop-names-files.json (which file is current). Screens fetch the file once and translate every stop name in the browser
// (lib/stop-names-client.ts), so translated names cost the server and DB nothing. Hashed names: cached for a year (next.config).
// Re-run after scripts/import-stop-names.ts --write, then deploy. Reads the DB only. Usage: npm run export-stop-names
// Bus last stops that aren't stops (동 names, 차고지, 아파트 …) come from scripts/data/bus-terminal-names.json (11-28, 526 names; 11-29 +873
// route-API-only stops: expressway points, airport platforms, stops missing from the DB, stored without (경유)/(미정차)/(가상)/(중));
// a stop's own translation wins when both have the name. scripts/data/stop-name-fixes.json wins over both (11-29).
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { getSql } from '../lib/db.ts';
import { NAME_LANGS, joinParts, koKey, type StopNames } from '../lib/stop-names.ts';

const sql = getSql();
const rows = await sql<{ name: string; names: StopNames }[]>`select distinct on (name) name, names from stations where names is not null order by name`;
await sql.end();
const terminals: Record<string, StopNames> = JSON.parse(readFileSync(new URL('./data/bus-terminal-names.json', import.meta.url), 'utf8'));
// Fixes win over the DB: the 서울 엑셀's 용산구 rows are shifted by one (scripts/data/stop-name-fixes.json _why).
const { _why, ...fixes }: Record<string, StopNames> = JSON.parse(readFileSync(new URL('./data/stop-name-fixes.json', import.meta.url), 'utf8'));

const dir = new URL('../public/stop-names/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const f of readdirSync(dir)) rmSync(new URL(f, dir));
const files: Record<string, string> = {};
for (const l of NAME_LANGS) {
  const map: Record<string, string> = {};
  for (const [ko, n] of Object.entries(fixes)) if (n[l]) map[koKey(ko)] = n[l]!;
  for (const r of rows) if (r.names[l]) map[koKey(r.name)] ??= r.names[l]!;
  for (const [ko, n] of Object.entries(terminals)) if (n[l]) map[koKey(ko)] ??= n[l]!;
  for (const k in map) map[k] = joinParts(l, map[k]);
  const json = JSON.stringify(map);
  files[l] = `${l}.${createHash('sha256').update(json).digest('hex').slice(0, 10)}.json`;
  writeFileSync(new URL(files[l], dir), json);
  console.log(`${files[l]}: ${Object.keys(map).length.toLocaleString()} names, ${Math.round(json.length / 1024)}KB`);
}
writeFileSync(new URL('../lib/stop-names-files.json', import.meta.url), JSON.stringify(files, null, 2) + '\n');
