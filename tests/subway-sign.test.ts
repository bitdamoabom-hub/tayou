import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast, leftRow, lineTone, nameLines, pastMine, SIDE, sideNames, signSpot, signX } from '../lib/subway-sign.ts';
import { LINES } from '../lib/subway.ts';
import { lineView, PASSED_AT, stationsAfter } from '../lib/subway-motion.ts';
import { directionsAt, POSITION_LINES, type Graph } from '../lib/subway-graph.ts';

const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const viewOf = (id: string, updn: string) => {
  const { ids } = lineView(g, id, updn);
  return { rows: ids.map(x => g.stations[x].name), mine: ids.indexOf(id), after: stationsAfter(g, id, updn, SIDE).map(x => g.stations[x].name), loop: (g.next[`${id}|${updn}`] ?? []).includes(ids[0]) };
};
const idOf = (name: string, line: string) => Object.entries(g.stations).find(([, s]) => s.name === name && s.line === line)![0];

test('every line: names, rail and tab text are readable on its panel', () => {
  for (const { name, color } of Object.values(LINES)) {
    const t = lineTone(color);
    assert.ok(contrast([255, 255, 255], t.top) >= 4.5, `${name} names`);
    assert.ok(contrast(t.rail, t.mid) >= 3, `${name} rail`);
    assert.ok(contrast(t.on, t.line) >= 3, `${name} tab`);
  }
});

test('station names break between words', () => {
  assert.deepEqual(nameLines('명동', 4), ['명동']);
  assert.deepEqual(nameLines('동대문역사문화공원', 4), ['동대문', '역사문화', '공원']);
  assert.deepEqual(nameLines('동대문역사문화공원', 5), ['동대문역사', '문화공원']);
  assert.deepEqual(nameLines('고속터미널', 4), ['고속', '터미널']);
  assert.deepEqual(nameLines('인천공항1터미널', 5), ['인천공항', '1터미널']);
  for (const s of Object.values(g.stations)) {
    const n = s.name.replace(/\(.*\)$/, ''), lines = nameLines(n, 4);
    assert.equal(lines.join(''), n);
    assert.ok(lines.length <= 3 && lines.every(l => l.length <= 4), lines.join('/'));
    assert.ok(nameLines(n, 5).length <= 2, nameLines(n, 5).join('/'));
  }
});

test('the track is wider beside my station and never turns back', () => {
  assert.equal(signX(0), 50);
  for (let r = -5; r < 5; r += 0.1) assert.ok(signX(r + 0.1) >= signX(r));
  assert.ok(signX(1) - signX(0) > signX(2) - signX(1));
});

const v = { rows: ['a', 'b', 'c', 'd', 'e'], mine: 2 };
test('진입 before the platform, 도착 on it, 출발 past it', () => {
  const stop = { a: 2, b: 3, t: 100_000, sec: 100 };
  assert.deepEqual(signSpot(stop, '0', 2, v, 0), { rel: -0.25, state: '진입', moving: true });
  assert.deepEqual(signSpot(stop, '1', 2, v, 0), { rel: 0, state: '도착', moving: false });
  const out = signSpot(stop, '2', 2, v, 100_000);
  assert.equal(out.state, '출발');
  assert.ok(out.rel >= 0.25);
  assert.equal(signSpot({ at: 2 }, '1', 2, v, 0).state, '도착'); // ends here
});

test('a train still coming never reaches the platform before the feed says so, and only moves forward', () => {
  const leg = { a: 1, b: 2, t: 0, sec: 100 };
  let last = -Infinity;
  for (let p = 1; p <= 1.85; p += 0.05) {
    const s = signSpot(leg, '2', p, v, 1);
    assert.equal(s.state, null);
    assert.ok(s.rel >= last - 1e-9 && s.rel <= -0.55 + 1e-9, String(s.rel));
    last = s.rel;
  }
});

test('출발 counts as gone at once, 도착 does not', () => {
  const leg = { a: 2, b: 3, t: 0, sec: 100 };
  assert.equal(leftRow({ leg, st: '2' }, 2, 2, PASSED_AT), 2 + PASSED_AT);
  assert.equal(leftRow({ leg, st: '1' }, 2, 2, PASSED_AT), 2);
});

test('2호선 loop: names on both sides, and a train past mine is drawn past it', () => {
  const id = idOf('강남', '1002'), inn = viewOf(id, '내선'), out = viewOf(id, '외선');
  assert.equal(inn.loop, true);
  const sides = [sideNames(inn, out)!, sideNames(out, inn)!].map(s => s.map(n => n.replace(/\(.*\)$/, '')));
  assert.deepEqual(sides.sort(), [['교대', '서초', '방배'], ['역삼', '선릉', '삼성']].sort());
  assert.equal(pastMine(inn, 0), 1);
  assert.equal(pastMine(inn, inn.mine - 1), -1);
});

test('6호선 응암순환 runs one way: 구산 still has 응암 after it', () => {
  const v = viewOf(idOf('구산', '1006'), '하행');
  assert.equal(sideNames(v, null)![0], '연신내');
  assert.equal(sideNames(null, v)![0], '응암');
});

test('a terminus is not a loop: its far end is not drawn past it', () => {
  const v = viewOf(idOf('오이도', '1004'), '하행');
  assert.equal(v.loop, false);
  assert.equal(pastMine(v, 0), -v.mine);
});

test('every station has the same neighbours whichever direction names them, forks aside', () => {
  let differ = 0;
  for (const [id, s] of Object.entries(g.stations)) {
    if (!POSITION_LINES[s.line]) continue;
    const dirs = directionsAt(g, id);
    if (dirs.length < 2) continue;
    const [a, b] = dirs.map(d => viewOf(id, d));
    const from = sideNames(a, null)!, to = sideNames(null, b)!;
    if (a.mine > 0 && b.mine < b.rows.length - 1 && from.join() !== to.join()) differ++;
  }
  assert.ok(differ <= 8, String(differ));
});
