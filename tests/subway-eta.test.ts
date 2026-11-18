import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scheduledSec, withSchedule } from '../lib/subway-eta.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';
import type { ExpressServices, ExpressStops } from '../lib/subway-express.ts';
import type { SubwayLine, SubwayTrain } from '../lib/subway.ts';
import type { LiveTrain } from '../lib/subway-live.ts';

const json = (f: string) => JSON.parse(readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8'));
const g: Graph = json('subway-graph.json'), times: Times = json('subway-segments.json'), ex: ExpressStops = json('subway-express.json');
const idOf = (name: string, line: string) => Object.keys(g.stations).find(k => g.stations[k].line === line && g.stations[k].name === name)!;
/** runs between consecutive stations + dwell at the middle ones, straight from the segment file */
const expected = (line: string, updn: string, names: string[]) => {
  const ids = names.map(n => idOf(n, line));
  let s = 0;
  for (let i = 0; i < ids.length - 1; i++) s += times.run[`${ids[i]}>${ids[i + 1]}`];
  for (const id of ids.slice(1, -1)) s += times.dwell[`${id}|${updn}`] ?? 30;
  return s;
};

test('scheduledSec: 4호선 금정 → 정부과천청사 상행 = runs + middle dwells from the timetable', () => {
  const s = scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4)!;
  assert.equal(s, expected('1004', '상행', ['금정', '범계', '평촌', '인덕원', '정부과천청사']));
  assert.ok(s !== 4 * 120);
});

test('scheduledSec: the API name finds the station (서울 = 서울역)', () => {
  assert.notEqual(scheduledSec(g, times, ex, '1001', '하행', '서울', '영등포', '일반', null), null);
});

test('scheduledSec: no way from there (other branch, wrong direction) or stops far off → null', () => {
  assert.equal(scheduledSec(g, times, ex, '1004', '하행', '금정', '정부과천청사', '일반', 4), null); // wrong direction
  assert.equal(scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 9), null); // 4 edges vs stops 9
  assert.equal(scheduledSec(g, times, ex, '1001', '하행', '개봉', '가산디지털단지', '일반', null), null); // 경인선 → 경부선 갈래: no way
});

test('scheduledSec: an express adds no dwell where it does not stop', () => {
  // 9호선 김포공항 → 당산 상행: 급행은 공항시장·신방화·양천향교·증미·등촌·신목동·선유도를 지나침
  const local = scheduledSec(g, times, ex, '1009', '상행', '김포공항', '당산', '일반', null)!;
  const exp = scheduledSec(g, times, ex, '1009', '상행', '김포공항', '당산', '급행', null)!;
  assert.ok(exp < local);
});

test('withSchedule: fills sched only for trains without rawSec and not arriving', () => {
  const base = { dest: '불암산', kind: '일반', last: false, stops: 4, status: '', now: '금정', at: 0 };
  const lines: SubwayLine[] = [{ id: '1004', name: '4호선', color: '', directions: [{ updn: '상행', heading: '과천', trains: [
    { ...base, no: 'A', rawSec: 300, arriving: false }, { ...base, no: 'B', rawSec: null, arriving: true, stops: 0 }, { ...base, no: 'C', rawSec: null, arriving: false },
  ] }] }];
  const [a, b, c] = withSchedule(lines, '정부과천청사', g, times, ex)[0].directions[0].trains;
  assert.equal(a.sched, undefined);
  assert.equal(b.sched, undefined);
  assert.equal(c.sched, scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4));
});

const svc: ExpressServices = json('subway-express-services.json');
const pos = (o: Partial<LiveTrain>): LiveTrain => ({ line: '1004', no: 'C', updn: '상행', st: idOf('범계', '1004'), sttus: '1', t: 40_000, term: '', dest: '', express: false, last: false, miss: 0, ...o });
const one = (lines: SubwayLine[], name: string, opt: Parameters<typeof withSchedule>[5]) => withSchedule(lines, name, g, times, ex, opt)[0].directions[0].trains[0];
const card = (o: Partial<SubwayTrain>, line = '1004', updn = '상행'): SubwayLine[] => [{ id: line, name: '', color: '', directions: [{ updn, heading: '', trains: [
  { no: 'C', dest: '불암산', kind: '일반', last: false, rawSec: null, stops: 4, arriving: false, status: '', now: '금정', at: 100_000, ...o },
] }] }];

test('withSchedule with positions: counts from the station the position feed saw, from when it saw it (backtest 2026-11-18: 72% → 86% within 1 min)', () => {
  const t = one(card({}), '정부과천청사', { pos: [pos({})], now: 200_000 });
  const run = expected('1004', '상행', ['범계', '평촌', '인덕원', '정부과천청사']);
  // secondsLeft counts from at (100 s); the position row is from 40 s → 60 s more have passed than at says
  assert.equal(t.sched, run - 60);
});

test('withSchedule with positions: a lingering (missed) train, another direction or a position past my station → arrival station as before', () => {
  const before = scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4);
  assert.equal(one(card({}), '정부과천청사', { pos: [pos({ miss: 1 })], now: 200_000 }).sched, before);
  assert.equal(one(card({}), '정부과천청사', { pos: [pos({ updn: '하행' })], now: 200_000 }).sched, before);
  assert.equal(one(card({}), '정부과천청사', { pos: [pos({ st: idOf('사당', '1004') })], now: 200_000 }).sched, before);
});

test('withSchedule with positions: a future position time (clock ahead) counts as now', () => {
  const t = one(card({ at: 200_000 }), '정부과천청사', { pos: [pos({ t: 500_000 })], now: 200_000 });
  assert.equal(t.sched, expected('1004', '상행', ['범계', '평촌', '인덕원', '정부과천청사']));
});

test('withSchedule: an express the position feed flags (arrival feed says 일반) skips the dwells of stations its service passes', () => {
  // 1호선 상행 역곡 → 영등포, bound for 용산: 용산-동인천(급행) stops 역곡 개봉 구로 신도림 영등포, passes 온수 오류동 구일
  const c = card({ now: '역곡', stops: 7, dest: '용산' }, '1001');
  const p = pos({ line: '1001', st: idOf('역곡', '1001'), t: 100_000 });
  const local = one(c, '영등포', { svc, pos: [p], now: 100_000 }).sched!;
  const exp = one(c, '영등포', { svc, pos: [{ ...p, express: true }], now: 100_000 }).sched!;
  const passed = ['온수(성공회대입구)', '오류동', '구일'].reduce((s, n) => s + (times.dwell[`${idOf(n, '1001')}|상행`] ?? 30), 0);
  assert.equal(local - exp, passed);
});
