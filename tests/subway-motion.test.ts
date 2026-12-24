import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardedTrain, cardTrack, forward, justPassed, legStatus, lineView, passedMine, trainPoint } from '../lib/subway-motion.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';
import type { LiveTrain } from '../lib/subway-live.ts';

const g: Graph = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
const times: Times = JSON.parse(readFileSync(new URL('../lib/subway-segments.json', import.meta.url), 'utf8'));
const id = (name: string, line: string) => Object.entries(g.stations).find(([, s]) => s.name === name && s.line === line)![0];
const names = (ids: string[]) => ids.map(x => g.stations[x].name);
const T0 = 1_700_000_000_000;
const train = (st: string, sttus: LiveTrain['sttus'], extra: Partial<LiveTrain> = {}): LiveTrain =>
  ({ line: '1004', no: '4634', updn: '상행', st, sttus, t: T0, term: id('불암산', '1004'), dest: '불암산', express: false, last: false, miss: 0, ...extra });

const view = lineView(g, id('인덕원', '1004'), '상행', 8, 2);
const at = (name: string) => view.ids.indexOf(id(name, '1004'));
const run = (a: string, b: string) => times.run[`${id(a, '1004')}>${id(b, '1004')}`];

test('4호선 인덕원 상행: 8 stations up, 2 down', () => {
  assert.equal(view.ids.length, 11);
  assert.deepEqual(names(view.ids).slice(3), ['수리산', '산본', '금정', '범계', '평촌', '인덕원', '정부과천청사', '과천']);
  assert.deepEqual(view.branches, []);
});

test('every row is a station with a name (경의중앙: every 노선 보기 failed on a stop past 문산)', () => {
  for (const [k, s] of Object.entries(g.stations)) for (const updn of ['상행', '하행', '내선', '외선'])
    if (g.next[`${k}|${updn}`]) assert.ok(lineView(g, k, updn).ids.every(x => g.stations[x]), `${s.line} ${s.name} ${updn}`);
});

test('a train is never shown stepping back, except where the loop starts over', () => {
  assert.equal(forward(undefined, 3), 3);
  assert.equal(forward(3.4, 3), 3.4);
  assert.equal(forward(3.4, 4), 4);
  assert.equal(forward(19.85, 0), 0);
});

test('just departed → at the station', () => {
  assert.equal(trainPoint(train(id('산본', '1004'), '2'), view.ids, g, times, T0), at('산본'));
});

test('half the run → halfway to the next station', () => {
  const p = trainPoint(train(id('산본', '1004'), '2'), view.ids, g, times, T0 + (run('산본', '금정') * 1000) / 2)!;
  assert.ok(Math.abs(p - (at('산본') + 0.5)) < 0.01, String(p));
});

test('past the run → waits at 85%', () => {
  assert.equal(trainPoint(train(id('산본', '1004'), '2'), view.ids, g, times, T0 + run('산본', '금정') * 3000), at('산본') + 0.85);
});

test('전역 출발 (3): moving from the station before', () => {
  const p = trainPoint(train(id('금정', '1004'), '3'), view.ids, g, times, T0 + (run('산본', '금정') * 1000) / 2)!;
  assert.ok(Math.abs(p - (at('산본') + 0.5)) < 0.01, String(p));
});

test('도착 just now → on the station', () => {
  assert.equal(trainPoint(train(id('평촌', '1004'), '1'), view.ids, g, times, T0), at('평촌'));
});

// The Korail stretch never sends 출발: a 도착 row stays until the next station, so after the dwell the train is on its way.
test('도착 long ago → moving toward the next station after the dwell', () => {
  const dwell = times.dwell[`${id('산본', '1004')}|상행`] ?? 30;
  const p = trainPoint(train(id('산본', '1004'), '1'), view.ids, g, times, T0 + (dwell + run('산본', '금정') / 2) * 1000)!;
  assert.ok(Math.abs(p - (at('산본') + 0.5)) < 0.01, String(p));
});

test('진입 → on the station, leaves after entering + dwell', () => {
  assert.equal(trainPoint(train(id('평촌', '1004'), '0'), view.ids, g, times, T0), at('평촌'));
  assert.ok(trainPoint(train(id('평촌', '1004'), '0'), view.ids, g, times, T0 + 600_000)! > at('평촌'));
});

test('at its terminal → stays', () => {
  const tr = train(id('평촌', '1004'), '1', { term: id('평촌', '1004') });
  assert.equal(trainPoint(tr, view.ids, g, times, T0 + 600_000), at('평촌'));
});

test('no timetable run → 120 s', () => {
  const p = trainPoint(train(id('산본', '1004'), '2'), view.ids, g, { run: {}, dwell: {} }, T0 + 60_000)!;
  assert.ok(Math.abs(p - (at('산본') + 0.5)) < 0.01, String(p));
});

test('station outside the view → null', () => {
  assert.equal(trainPoint(train(id('사당', '1004'), '1'), view.ids, g, times, T0), null);
});

test('5호선 천호 상행: the longer branch above 강동, the other one noted', () => {
  const v = lineView(g, id('천호(풍납토성)', '1005'), '상행', 8, 2);
  assert.deepEqual(names(v.ids).slice(5, 9), ['굽은다리(강동구민회관앞)', '길동', '강동', '천호(풍납토성)']);
  assert.deepEqual(v.branches.map(b => [g.stations[b.at].name, g.stations[b.from].name]), [['강동', '둔촌동']]);
});

test('whole line by default: 4호선 인덕원 상행 shows all 51 stations once, 진접선 included', () => {
  const v = lineView(g, id('인덕원', '1004'), '상행');
  assert.equal(v.ids.length, 51);
  assert.equal(new Set(v.ids).size, 51);
  assert.equal(names(v.ids)[0], '오이도'); // top: where 상행 trains come from
  assert.deepEqual(names(v.ids).slice(-4), ['불암산', '별내별가람', '오남', '진접']);
  assert.equal(run('오남', '진접'), 150); // TAGO timetable (the Seoul feeds have no 진접선)
});

test('whole line on loops: 2호선 circle and 6호선 응암 loop list each station once', () => {
  for (const [name, line] of [['시청', '1002'], ['강남', '1002'], ['응암', '1006'], ['역촌', '1006'], ['합정', '1006']] as const)
    for (const updn of line === '1002' ? ['내선', '외선'] : ['상행', '하행']) {
      const v = lineView(g, id(name, line), updn);
      assert.equal(new Set(v.ids).size, v.ids.length, `${name} ${updn}: ${names(v.ids).join(',')}`);
      if (name !== '역촌') assert.ok(v.ids.length > 20, `${name} ${updn}: ${v.ids.length}`); // 역촌 sits on the one-way loop: the loop only
    }
});

test('cardTrack: stations before mine, nearest first; past me dropped; one train kept beyond the track', () => {
  const at = (p: number) => ({ t: p, p });
  assert.deepEqual(cardTrack([at(10), at(1), at(7.5), at(3), at(12)], 10, 5).map(x => x.pos), [0, 2.5, 7]);
  assert.deepEqual(cardTrack([at(10.5), at(11)], 10, 5), []); // left my station
  assert.deepEqual(cardTrack([at(10.05)], 10, 5).map(x => x.pos), [0]); // a hair past: still drawn at my station
});

test('passedMine: trains a quarter row past my station have left (the 도착 row can stay a minute longer)', () => {
  const tr = (no: string, p: number) => ({ t: { no }, p });
  assert.deepEqual(passedMine([tr('a', 8), tr('b', 8.2), tr('c', 8.25), tr('d', 9.4), tr('e', 6)], 8), ['c', 'd']);
  assert.deepEqual(passedMine([], 8), []);
});

test('justPassed: the nearest train that has left my station, up to 2 rows on (방금 떠난 열차)', () => {
  const tr = (no: string, p: number) => ({ t: { no }, p });
  assert.equal(justPassed([tr('far', 9.9), tr('near', 8.6), tr('coming', 7.5)], 8)?.t.no, 'near');
  assert.equal(justPassed([tr('at', 8.1)], 8), null); // still at my station
  assert.equal(justPassed([tr('gone', 10.5)], 8), null); // too far: not "just"
});

test('legStatus: where the position feed has the train, in words (stops counted to my station)', () => {
  const rows = ['산본', '금정', '범계', '평촌', '인덕원(과천)', '정부과천청사'], mine = 5, now = 1_000_000;
  assert.equal(legStatus({ at: 2 }, rows, mine, now), '3정거장 전 · 범계 도착');
  assert.equal(legStatus({ a: 4, b: 5, t: now - 1000, sec: 120 }, rows, mine, now), '인덕원 출발'); // left the station before mine
  assert.equal(legStatus({ a: 4, b: 5, t: now + 20_000, sec: 120 }, rows, mine, now), '인덕원 도착'); // still in its dwell
  assert.equal(legStatus({ a: 3, b: 4, t: now - 1000, sec: 120 }, rows, mine, now), '2정거장 전 · 평촌 출발');
  assert.equal(legStatus({ at: 5 }, rows, mine, now), '도착');
  assert.equal(legStatus({ a: 5, b: 6, t: now - 1000, sec: 120 }, rows, mine, now), null); // already left mine
  assert.equal(legStatus({ at: 9 }, rows, mine, now), null);
});

test('boardedTrain: the train standing at my station, else one that left it under a row ago; none when only an earlier one is far on', () => {
  const tr = (no: string, p: number) => ({ t: { no }, p });
  assert.equal(boardedTrain([tr('coming', 7.3), tr('at', 8.1), tr('left', 8.6)], 8)?.t.no, 'at'); // 탔어요 at the platform: the one in
  assert.equal(boardedTrain([tr('entering', 7.9), tr('left', 8.6)], 8)?.t.no, 'entering');
  assert.equal(boardedTrain([tr('coming', 7.3), tr('left', 8.6)], 8)?.t.no, 'left'); // tapped after it pulled out
  assert.equal(boardedTrain([tr('coming', 7.3), tr('gone', 9.4)], 8), null); // the earlier train is too far on to be mine: pick by hand
});
