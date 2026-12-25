import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scheduledSec, withSchedule } from '../lib/subway-eta.ts';
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';
import { withExpress, type ExpressServices, type ExpressStops } from '../lib/subway-express.ts';
import { decideSubwayArrival, type SubwayAlertRow } from '../lib/subway-alert-logic.ts';
import type { SubwayLine, SubwayTrain } from '../lib/subway.ts';
import { ENTER_SEC, LEFT_LATE_SEC, passRun, type LiveTrain } from '../lib/subway-live.ts';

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

test('scheduledSec: an express never takes the long stop where 9호선 locals wait for it to pass', () => {
  const t: Times = { run: times.run, dwell: { ...times.dwell, [`${idOf('가양', '1009')}|상행`]: 155 } };
  const sec = (kind: string, at: number) => scheduledSec(g, { ...t, dwell: { ...t.dwell, [`${idOf('가양', '1009')}|상행`]: at } }, ex, '1009', '상행', '마곡나루', '염창', kind, null)!;
  assert.equal(sec('일반', 155) - sec('일반', 30), 125);
  assert.equal(sec('급행', 155), sec('급행', 30));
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

const dwellAt = (name: string) => times.dwell[`${idOf(name, '1004')}|상행`] ?? 30;
test('withSchedule with positions: counts from the station the position feed saw, from when it saw it, by what its stamp means (2026-12-25: within 30 s 31% → 73%)', () => {
  const sched = (o: Partial<LiveTrain>) => one(card({}), '정부과천청사', { pos: [pos(o)], now: 200_000 }).sched;
  const run = expected('1004', '상행', ['범계', '평촌', '인덕원', '정부과천청사']), stop = dwellAt('범계');
  // secondsLeft counts from at (100 s); the position row is from 40 s → 60 s more have passed than at says
  assert.equal(sched({ sttus: '1' }), stop + run - 60); // 도착: its stop there is still to come
  assert.equal(sched({ sttus: '0' }), ENTER_SEC + stop + run - 60);
  assert.equal(sched({ sttus: '2' }), run - LEFT_LATE_SEC - 60); // 출발 is stamped late
  assert.equal(sched({ sttus: '3' }), expected('1004', '상행', ['금정', '범계', '평촌', '인덕원', '정부과천청사']) - LEFT_LATE_SEC - 60); // on its way from 금정
});

test('withSchedule with positions: a train the API sends seconds for counts from its position too (2026-12-25: the API said it 1 min+ late for 20% of them, this for 0.5%)', () => {
  const by = (o: Partial<SubwayTrain>, p = [pos({})]) => one(card(o), '정부과천청사', { pos: p, now: 200_000 });
  assert.equal(by({ rawSec: 300 }).rawSec, by({}).sched); // stays rawSec: the screen says 3분, not 약 3분
  assert.equal(by({ rawSec: 300 }).sched, undefined);
  assert.equal(by({ rawSec: 300 }, []).rawSec, 300); // not in the position feed
});

test('withSchedule with positions: how many stops away, where the API sends only seconds (2~9호선): N정거장 전 alerts ring by it', () => {
  const stops = (o: Partial<SubwayTrain>, p: Partial<LiveTrain> = {}) => one(card(o), '정부과천청사', { pos: [pos(p)], now: 200_000 }).stops;
  assert.equal(stops({ rawSec: 300, stops: null }), 3); // 범계 → 평촌 · 인덕원 · 정부과천청사
  assert.equal(stops({ rawSec: 300, stops: null }, { sttus: '3' }), 4); // still on its way to 범계
  assert.equal(stops({ stops: 2 }), 2); // the API's own count goes with its words
});

test('withSchedule with positions: a lingering (missed) train or another direction → arrival station as before', () => {
  const before = scheduledSec(g, times, ex, '1004', '상행', '금정', '정부과천청사', '일반', 4);
  assert.equal(one(card({}), '정부과천청사', { pos: [pos({ miss: 1 })], now: 200_000 }).sched, before);
  assert.equal(one(card({}), '정부과천청사', { pos: [pos({ updn: '하행' })], now: 200_000 }).sched, before);
});

test('withSchedule with positions: a future position time (clock ahead) counts as now', () => {
  const t = one(card({ at: 200_000 }), '정부과천청사', { pos: [pos({ t: 500_000 })], now: 200_000 });
  assert.equal(t.sched, dwellAt('범계') + expected('1004', '상행', ['범계', '평촌', '인덕원', '정부과천청사']));
});

test('withSchedule: an express the position feed flags (arrival feed says 일반) skips the stops its service passes and runs on faster', () => {
  // 1호선 상행 역곡 → 영등포, bound for 용산: 용산-동인천(급행) stops 역곡 개봉 구로 신도림 영등포, passes 온수 오류동 구일
  const c = card({ now: '역곡', stops: 7, dest: '용산' }, '1001');
  const p = pos({ line: '1001', st: idOf('역곡', '1001'), t: 100_000 });
  const local = one(c, '영등포', { svc, pos: [p], now: 100_000 }).sched!;
  const exp = one(c, '영등포', { svc, pos: [{ ...p, express: true }], now: 100_000 }).sched!;
  const passed = [['온수(성공회대입구)', '오류동'], ['오류동', '개봉'], ['구일', '구로']].map(ns => ns.map(n => idOf(n, '1001')));
  const saved = passed.reduce((s, [a, b]) => s + (times.dwell[`${a}|상행`] ?? 30) + (1 - passRun('1001')) * times.run[`${a}>${b}`], 0);
  assert.ok(Math.abs(local - exp - saved) <= 1, `${local - exp} vs ${saved}`);
});

test('withSchedule fill: every train on its way, so an alert for a 12 min walk finds one (the API lists 2 a direction, often ones that already left)', () => {
  // 동작 상행 2026-12-25 14:29:30: two 동작 도착 rows, 4588 long gone (삼각지), 4590 cut off behind them
  const rows = ['4588', '4592'].map(no => ({ no, dest: '불암산', kind: '일반', last: false, rawSec: null, stops: 0, arriving: true, status: '도착', now: '동작', at: 200_000 }));
  const api: SubwayLine[] = [{ id: '1004', name: '', color: '', directions: [{ updn: '상행', heading: '', trains: rows }] }];
  const at = (no: string, st: string, o: Partial<LiveTrain> = {}) => pos({ no, st: idOf(st, '1004'), t: 200_000, ...o });
  const feed = [at('4588', '삼각지'), at('4596', '산본'), at('4590', '사당'), at('4594', '경마공원'), at('4600', '고잔', { miss: 1 }), at('4601', '사당', { updn: '하행' })];
  const got = (fill: number) => withSchedule(api, '동작(현충원)', g, times, ex, { pos: feed, now: 200_000, fill })[0].directions[0].trains;
  assert.deepEqual(got(Infinity).map(t => [t.no, t.stops]), [['4592', 0], ['4590', 2], ['4594', 5], ['4596', 13]]);
  const alert = { id: 1, name: '동작(현충원)', lineId: '1004', updn: '상행', heading: '', kind: 'arrival', threshold: null, leadMin: 12, days: 127, startTime: '00:00', endTime: '23:59', active: true,
    lastNotifiedOn: null, skipHolidays: false, expressOnly: false } as SubwayAlertRow;
  const d = decideSubwayArrival(alert, withSchedule(api, '동작(현충원)', g, times, ex, { pos: feed, now: 200_000, fill: Infinity }), 200_000);
  assert.equal(d.notify && d.plate, '4594');
});

test('withSchedule: the feed drops a train 5 min after its last stamp, so one it lacks before a longer run left at least that long ago', () => {
  const said = (line: string, updn: string, at: string, now: string, feed: Partial<LiveTrain>[]) => withSchedule(card({ no: 'A2261', dest: '', now, at: 320_000, rawSec: null, stops: 2 }, line, updn), at, g, times, ex,
    { pos: feed.map(p => pos({ line, updn, no: 'A1', ...p })), now: 330_000 })[0].directions[0].trains.map(t => (t.rawSec ?? t.sched)! + t.at / 1000)[0];
  const arex = (now: string, feed: Partial<LiveTrain>[]) => said('1065', '상행', '김포공항', now, feed), other = { st: idOf('검암', '1065') };
  assert.equal(arex('디지털미디어시티', [other]), arex('디지털미디어시티', [{ no: 'A2261', st: idOf('디지털미디어시티', '1065'), sttus: '2', t: 30_000 }]));
  assert.ok(arex('디지털미디어시티', []) > arex('디지털미디어시티', [other]) + 200); // no feed for this line: by the API's row
  assert.equal(arex('홍대입구', [other]), arex('홍대입구', [])); // 3 min to the next station: not that
  assert.equal(said('1032', '상행', '구성', '동탄', [{ st: idOf('성남', '1032') }]), said('1032', '상행', '구성', '동탄', [])); // the line's first station: trains stand there longer
});

test('withSchedule fill: an express that passes my station is not added, one that stops here is', () => {
  const none: SubwayLine[] = [{ id: '1001', name: '', color: '', directions: [{ updn: '상행', heading: '', trains: [] }] }];
  const p = pos({ line: '1001', no: 'X', st: idOf('역곡', '1001'), dest: '용산', express: true, t: 200_000 });
  const nos = (name: string) => withSchedule(none, name, withExpress(g, ex), times, ex, { svc, pos: [p], now: 200_000, fill: 3 })[0].directions[0].trains.map(t => `${t.kind} ${t.no}`);
  assert.deepEqual([nos('오류동'), nos('영등포')], [[], ['급행 X']]);
});

test('2호선: a train for 성수 goes on round the circle there under a new number, so it is timed for the stations after it; one for 신도림 or off the 성수지선 ends', () => {
  const at = (st: string, dest: string, o: Partial<LiveTrain> = {}) => pos({ line: '1002', updn: '외선', no: '2195', st: idOf(st, '1002'), term: idOf(dest, '1002'), dest, t: 200_000, ...o });
  const none: SubwayLine[] = [{ id: '1002', name: '', color: '', directions: [{ updn: '외선', heading: '', trains: [] }] }];
  const got = (name: string, p: LiveTrain) => withSchedule(none, name, g, times, ex, { pos: [p], now: 200_000, fill: 3 })[0].directions[0].trains.map(t => [t.stops, t.rawSec])[0];
  const round = expected('1002', '외선', ['건대입구', '성수', '뚝섬', '한양대', '왕십리(성동구청)']);
  assert.deepEqual(got('왕십리(성동구청)', at('건대입구', '성수')), [4, round + (times.dwell[`${idOf('건대입구', '1002')}|외선`] ?? 30)]);
  assert.ok(times.dwell[`${idOf('성수', '1002')}|외선`] > 45); // it stands there 1~2 min
  assert.equal(got('왕십리(성동구청)', at('성수', '성수', { sttus: '2', no: '2229' }))?.[0], 3); // the new number, just left
  assert.equal(got('건대입구', at('구의(광진구청)', '성수'))?.[0], 1); // before 성수: as ever
  assert.equal(got('서초', at('신도림', '신도림')), undefined);
  assert.equal(got('왕십리(성동구청)', at('용답', '성수', { dest: '성수지선' })), undefined);
  assert.equal(got('용답', at('건대입구', '성수')), undefined);
});

test('withSchedule: where the board and the position disagree the position is right (140 of 140, 2026-12-25): a train past my station is gone, one at the platform is there', () => {
  const at = (row: Partial<SubwayTrain>, st: string, sttus: LiveTrain['sttus']) =>
    withSchedule(card({ stops: null, rawSec: 169, ...row }), '평촌', g, times, ex, { pos: [pos({ st: idOf(st, '1004'), sttus })], now: 100_000 })[0].directions[0].trains.map(t => [t.no, t.arriving, t.stops]);
  const here: Partial<SubwayTrain> = { arriving: true, stops: 0, rawSec: null, status: '도착' };
  assert.deepEqual(at({}, '평촌', '1'), [['C', true, 0]]);
  assert.deepEqual([at({}, '평촌', '2'), at({}, '인덕원', '3'), at(here, '정부과천청사', '1')], [[], [], []]);
  assert.deepEqual([at(here, '평촌', '1'), at(here, '범계', '2')], [[['C', true, 0]], [['C', true, 0]]]); // the board is the quicker one now and then
  const round = (st: string) => withSchedule(card(here, '1002', '외선'), '왕십리(성동구청)', g, times, ex,
    { pos: [pos({ line: '1002', updn: '외선', st: idOf(st, '1002'), term: idOf('성수', '1002'), dest: '성수' })], now: 100_000 })[0].directions[0].trains.length;
  assert.deepEqual([round('신당'), round('한양대')], [0, 1]); // 2호선: every station is both before and after mine, the nearer way counts
});

test('withSchedule: a train waiting where it starts leaves by the timetable, so its place says nothing about when (방화 4~12 min, 용산 급행 9~15 min, 2026-12-25)', () => {
  const at = (sttus: LiveTrain['sttus']) => pos({ line: '1005', updn: '하행', st: idOf('방화', '1005'), term: idOf('마천', '1005'), dest: '마천', sttus });
  const got = (row: Partial<SubwayTrain>, p: LiveTrain) => withSchedule(card({ stops: null, rawSec: 420, now: '방화', ...row }, '1005', '하행'), '김포공항', g, times, ex,
    { pos: [p], now: 100_000, fill: 3 })[0].directions[0].trains;
  assert.deepEqual(got({}, at('1')).map(t => [t.no, t.rawSec]), [['C', 420]]); // the board's own "7분 후 (방화)"
  assert.deepEqual([got({}, at('3')).map(t => [t.no, t.rawSec, t.stops]), got({ no: 'X' }, at('3')).length], [[['C', 420, null]], 1]); // on its way there from the depot: it waits there first
  assert.ok(got({}, at('2'))[0].rawSec! < 300); // it left: timed by where it is
  assert.deepEqual([got({ no: 'X' }, at('0')).length, got({ no: 'X' }, at('2')).length], [1, 2]); // one the board doesn't list is added once it leaves
  // "2정거장 전" rings with an ordinary train's time to spare (방화 rarely sends 출발: counted once it left, 90 s were left), not all the 12 min it stands there
  assert.deepEqual([got({}, at('1'))[0].stops, got({ rawSec: 260 }, at('1'))[0].stops], [null, 2]);
  const mine = withSchedule(card({ no: 'X' }, '1005', '하행'), '방화', g, times, ex, { pos: [at('1')], now: 100_000, fill: 3 })[0].directions[0].trains; // my own station: it is here
  assert.deepEqual(mine.filter(t => t.no === 'C').map(t => [t.arriving, t.stops]), [[true, 0]]);
  const svc: ExpressServices = json('subway-express-services.json');
  const express = (st: string, sttus: LiveTrain['sttus']) => withSchedule(card({ no: 'X' }, '1001', '하행'), '신도림', withExpress(g, ex), times, ex, { svc, now: 100_000, fill: 3,
    pos: [pos({ line: '1001', updn: '하행', st: idOf(st, '1001'), term: idOf('동인천', '1001'), dest: '동인천', express: true, sttus })] })[0].directions[0].trains.filter(t => t.no === 'C').length;
  assert.deepEqual([express('용산', '1'), express('용산', '2'), express('노량진', '1')], [0, 1, 1]); // 용산 is mid-line, but 용산-동인천 starts there
});

test('withSchedule: a train that ends at my station and has ended goes: a minute after it got there, or when the feed no longer has it while the board says next door or here', () => {
  const got = (row: Partial<SubwayTrain>, feed: Partial<LiveTrain>[], name = '사당', line = '1004', updn = '하행') => withSchedule(card({ dest: name, stops: 1, now: '총신대입구(이수)', ...row }, line, updn), name, g, times, ex,
    { pos: feed.map(p => pos({ line, updn, no: 'X', dest: '오이도', st: idOf('금정', '1004'), sttus: '2', ...p })), now: 400_000, fill: 3 })[0].directions[0].trains.map(t => t.no);
  const here: Partial<SubwayTrain> = { arriving: true, stops: 0, status: '도착', now: '사당', at: 350_000 }, other = {}; // other: a train past my station, the feed works
  assert.deepEqual([got({}, [other]), got(here, [other]), got(here, [{ updn: '상행' }])], [[], [], []]); // the last one too, with no other train this way
  assert.deepEqual(got({ stops: 3, now: '이촌' }, [other]), ['C']); // further off it can be a real one, held for 5 min: 경강선 #7580 stood at 삼동, came to 판교 4 min later (2026-12-25)
  assert.deepEqual([got({}, []), got({ dest: '오이도' }, [other])], [['C'], ['C']]); // no feed for this line; one that goes on
  const at = (t: number): Partial<LiveTrain> => ({ no: 'C', dest: '사당', st: idOf('사당', '1004'), sttus: '1', t });
  assert.deepEqual([got(here, [at(350_000)]), got(here, [at(330_000)]), got({}, [{ ...at(300_000), sttus: '3' }])], [['C'], [], ['C']]); // 전역출발: still coming
  assert.deepEqual(got({ ...here, at: 330_000 }, [at(397_000)]), []); // the feed stamps some parked trains anew every few seconds: by the board's time then (암사 #8240, 2026-12-26)
  assert.deepEqual([got({ no: 'Y', dest: '오이도' }, [at(350_000)]), got({ no: 'Y', dest: '오이도' }, [{ ...at(300_000), sttus: '3' }])], [['Y'], ['Y', 'C']]); // one the board lacks is added from the feed only until it is here (모란 #8235, stamped anew for 20 min, 2026-12-26)
  assert.deepEqual(got({ ...here, now: '성수' }, [{ ...at(330_000), dest: '성수', st: idOf('성수', '1002') }], '성수', '1002', '외선'), ['C']); // 2호선 goes round again
});
