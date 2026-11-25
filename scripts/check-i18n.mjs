// Korean left in screen code (comments stripped): what still needs to move into lib/i18n/dict/*.ts.
// Usage: npm run check:i18n            → count per file
//        npm run check:i18n -- --strict → fail if any file outside the allow list has Korean
// Plan: docs/superpowers/plans/2026-11-26-webapp-ui-i18n.md Task 0.
import fs from 'node:fs';
import path from 'node:path';

// Not translated on purpose (plan "번역하지 않는 것") or not screen text: the dictionaries themselves, the operator screen, server-only
// code, the subway screens (station names come from the API; subway wording is a later batch), Korean grammar helpers.
const ALLOW = [
  /^lib\/i18n\//, /^app\/\[lang\]\/admin\//, /^app\/api\//,
  /^lib\/(db|seoul|tago|gbis|subway-tago|subway-tt|subway-line-source|subway-segments|subway-graph|notifications-server|community-server)\.ts$/,
  /^components\/(Subway|SubwayAlertSheet|LineSheet|ExpressStopsSheet|ExpressNext|PlatformView)\.tsx$/,
  /^lib\/(subway|subway-.*|fast-info|platform-view)\.ts$/,
];

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(p)) : /\.(tsx?|css)$/.test(e.name) ? [p] : [];
});

const strict = process.argv.includes('--strict');
const rows = [];
for (const f of [...walk('components'), ...walk('app'), ...walk('lib')].map(f => f.split(path.sep).join('/'))) {
  const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = src.split(/\r?\n/).map((l, i) => [i + 1, l.replace(/(^|[^:'"`])\/\/.*$/, '$1')]).filter(([, l]) => /[가-힣]/.test(l));
  if (lines.length) rows.push({ f, n: lines.length, first: lines[0][0], allowed: ALLOW.some(r => r.test(f)) });
}
rows.sort((a, b) => b.n - a.n);
const todo = rows.filter(r => !r.allowed);
for (const r of todo) console.log(`${String(r.n).padStart(4)}  ${r.f}:${r.first}`);
console.log(`\n${todo.length} files, ${todo.reduce((s, r) => s + r.n, 0)} lines with Korean to move (allowed: ${rows.length - todo.length} files)`);
if (strict && todo.length) process.exit(1);
