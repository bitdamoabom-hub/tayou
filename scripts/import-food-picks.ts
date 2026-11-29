// 주인장 픽 맛집: scripts/data/food-picks.csv (the user's list, KO/EN/ZH/JA columns) → lib/food-picks.json, which the app ships.
// Run after the CSV changes, then commit both. Usage: npm run import-food-picks [path/to/new.csv]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, toPicks } from '../lib/food-picks.ts';

const src = process.argv[2] ?? new URL('./data/food-picks.csv', import.meta.url);
const picks = toPicks(parseCsv(readFileSync(src, 'utf8')));
const bad = picks.filter(p => !(p.lat > 33 && p.lat < 39 && p.lng > 124 && p.lng < 132) || !p.t.ko.name);
if (bad.length) throw new Error(`좌표나 이름이 없는 줄: ${bad.map(p => p.id).join(', ')}`);
writeFileSync(new URL('../lib/food-picks.json', import.meta.url), JSON.stringify(picks, null, 1) + '\n');
console.log(`${picks.length}곳 → lib/food-picks.json`);
