import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { medianDwell, pairedRun, segmentTimes, tagoDirection, tagoSeconds, tagoToward, ttSeconds, type TtStop } from '../lib/subway-segments.ts';
import type { Graph } from '../lib/subway-graph.ts';

// 2호선 외선 역삼(Y) → 강남(G) → 교대(K); 내선 the other way.
const g: Graph = {
  stations: { Y: { name: '역삼', api: '역삼', line: '1002' }, G: { name: '강남', api: '강남', line: '1002' }, K: { name: '교대', api: '교대', line: '1002' } },
  next: { 'Y|외선': ['G'], 'G|외선': ['K'], 'K|내선': ['G'], 'G|내선': ['Y'] },
  express: [], posUpdn: {},
};
const s = (statnId: string, updn: string, trainNo: string, arrive: string, leave: string): TtStop => ({ statnId, updn, trainNo, arrive: ttSeconds(arrive), leave: ttSeconds(leave) });

test('ttSeconds parses, keeps 24:xx past midnight, rejects broken and 00:00:00', () => {
  assert.equal(ttSeconds('13:14:30'), 47670);
  assert.equal(ttSeconds('24:20:00'), 87600);
  assert.equal(ttSeconds('12::4:1:'), null);
  assert.equal(ttSeconds('00:00:00'), null);
  assert.equal(ttSeconds(''), null);
});

test('run = median of (B arrive − A leave) for the same train on a graph edge A→B', () => {
  const t = segmentTimes([
    s('Y', '외선', '2232', '13:14:30', '13:15:00'), s('G', '외선', '2232', '13:16:00', '13:16:30'),
    s('Y', '외선', '2234', '13:20:30', '13:21:00'), s('G', '외선', '2234', '13:22:30', '13:23:00'),
    s('Y', '외선', '2236', '13:25:30', '13:26:00'), s('G', '외선', '2236', '13:27:00', '13:27:30'),
  ], g);
  assert.equal(t.run['Y>G'], 60); // samples 60, 90, 60
});

test('dwell = median of (leave − arrive) per station and direction', () => {
  const t = segmentTimes([s('G', '외선', '1', '13:16:00', '13:16:30'), s('G', '외선', '2', '13:20:00', '13:21:00'), s('G', '외선', '3', '13:30:00', '13:30:30')], g);
  assert.equal(t.dwell['G|외선'], 30);
});

test('pairs that are not a graph edge, negative or over 900 s are skipped', () => {
  const t = segmentTimes([
    s('Y', '외선', '1', '13:00:00', '13:00:30'), s('K', '외선', '1', '13:03:00', '13:03:30'), // Y→K is not an edge (express-style skip)
    s('G', '외선', '2', '13:10:00', '13:10:30'), s('K', '외선', '2', '13:05:00', '13:05:30'), // negative
    s('Y', '외선', '3', '13:00:00', '13:00:30'), s('G', '외선', '3', '13:20:00', '13:20:30'), // 19.5 min
    s('Y', '외선', '4', '00:00:00', '00:00:00'), s('G', '외선', '4', '13:20:00', '13:20:30'), // no times
  ], g);
  assert.equal(t.run['Y>K'], undefined);
  assert.equal(t.run['G>K'], undefined);
  assert.equal(t.run['Y>G'], undefined);
});

test('tagoSeconds: HHMMSS to seconds of the day, empty or broken → null', () => {
  assert.equal(tagoSeconds('054330'), 20610);
  assert.equal(tagoSeconds('001030'), 630);
  assert.equal(tagoSeconds(''), null);
  assert.equal(tagoSeconds('0'), null);
  assert.equal(tagoSeconds('12:00'), null);
});

test('pairedRun: median gap to the first arrival after each departure; spread or too few → null', () => {
  const deps = Array.from({ length: 20 }, (_, i) => 20000 + i * 300);
  assert.equal(pairedRun(deps, deps.map(d => d + 90)), 90);
  assert.equal(pairedRun(deps.slice(0, 5), deps.slice(0, 5).map(d => d + 90)), null); // fewer than 10 pairs
  assert.equal(pairedRun(deps, deps.map((d, i) => d + (i % 2 ? 60 : 280))), null); // wrong direction: gaps all over
});

test('medianDwell: leave − arrive between 0 and 300 s', () => {
  assert.equal(medianDwell([{ arr: 100, dep: 130 }, { arr: 200, dep: 230 }, { arr: null, dep: 300 }, { arr: 10, dep: 900 }]), 30);
  assert.equal(medianDwell([{ arr: null, dep: 5 }]), null);
});

const real = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8')) as Graph;
const idOf = (name: string, line: string) => Object.keys(real.stations).find(id => real.stations[id].name === name && real.stations[id].line === line)!;
const ahead = (from: string, updn: string): Set<string> => { // station names reachable from `from` going updn
  const seen = new Set<string>(), todo = [from];
  while (todo.length) for (const n of real.next[`${todo.pop()}|${updn}`] ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return new Set([...seen].map(id => real.stations[id]?.name ?? ""));
};

test('tagoDirection: picks the TAGO direction whose terminals lie ahead in the graph', () => {
  const 공덕 = idOf('공덕', '1063');
  const toward문산 = ['상행', '하행'].find(u => ahead(공덕, u).has('문산'))!;
  const other = toward문산 === '상행' ? '하행' : '상행';
  assert.equal(tagoDirection(real, 공덕, toward문산, ['문산']), true);
  assert.equal(tagoDirection(real, 공덕, other, ['문산']), false);
  assert.equal(tagoDirection(real, 공덕, toward문산, ['문산역', '일산']), true); // "역" suffix and short-turn terminals
  assert.equal(tagoDirection(real, 공덕, toward문산, []), false);
});

test('tagoToward: a TAGO row goes our way when its terminal is ahead going updn and not the other way (신분당 mixes U/D)', () => {
  const 논현 = idOf('논현', '1077');
  const down = [...ahead(논현, '하행')].includes('광교(경기대)') ? '하행' : '상행', up = down === '하행' ? '상행' : '하행';
  assert.equal(tagoToward(real, 논현, down, '광교(경기대)'), true);
  assert.equal(tagoToward(real, 논현, up, '광교(경기대)'), false);
  assert.equal(tagoToward(real, 논현, up, '신사'), true);
  assert.equal(tagoToward(real, 논현, down, '논현'), false); // ends here: no run onward
});

test('lib/subway-segments.json has the measured runs over the timetable, every one an edge of the graph', () => {
  const json = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
  const table = json('../lib/subway-segments.json'), measured = json('../scripts/data/subway-measured-runs.json'), graph: Graph = json('../lib/subway-graph.json');
  const edges = new Set(Object.entries(graph.next).flatMap(([k, tos]) => tos.map(to => `${k.split('|')[0]}>${to}`)));
  assert.deepEqual(Object.entries(measured.run).filter(([k, v]) => table.run[k] !== v || !edges.has(k)), []);
  assert.deepEqual(Object.entries(measured.dwell).filter(([k, v]) => table.dwell[k] !== v), []);
});
