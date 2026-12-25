import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitLive, rideLive, liveSig, liveStep, mergeWaits, busWait, subwayWait, type LiveWait } from '../lib/live.ts';
import type { AlertRow, Arrival } from '../lib/alert-logic.ts';
import type { SubwayAlertRow } from '../lib/subway-alert-logic.ts';
import type { SubwayLine } from '../lib/subway.ts';

const kst = (hm: string) => Date.parse(`2026-11-24T${hm}:00+09:00`);
const w = (label: string, place: string, arrive: string, leave: string | null): LiveWait => ({
  mode: 'bus', label, place, arriveAt: kst(arrive), leaveAt: leave ? kst(leave) : null, stopsAway: 2, nowName: null, ref: {} });

test('waitLive sorts by leave time, falling back to arrival', () => {
  const p = waitLive([w('A', 'x', '08:20', '08:12'), w('B', 'y', '08:15', '08:09')], 0);
  assert.equal(p.kind === 'wait' && p.items.map((i) => i.label).join(), 'B,A');
  const q = waitLive([w('A', 'x', '08:20', null), w('B', 'y', '08:15', '08:16')], 0);
  assert.equal(q.kind === 'wait' && q.items[0].label, 'B');
});

test('waitLive merges same place into one line', () => {
  const p = waitLive([w('11-3', 'p', '08:15', '08:10'), w('11-5', 'p', '08:12', '08:08')], 0);
  assert.ok(p.kind === 'wait');
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].label, '11-5 08:12, 11-3 08:15');
});

test('waitLive keeps the 5 soonest places (FCM data is capped at 4 KB; an oversize send loses the device token)', () => {
  const many = Array.from({ length: 8 }, (_, i) => w(`B${i}`, `p${i}`, `08:${10 + i}`, null)).reverse();
  const p = waitLive(many, 0);
  assert.ok(p.kind === 'wait');
  assert.deepEqual(p.items.map((i) => i.label), ['B0', 'B1', 'B2', 'B3', 'B4']);
});

test('liveSig ignores 20s drift but not 40s, and ignores at', () => {
  const sig = (s: number, at = 0) => liveSig(waitLive([{ ...w('A', 'x', '08:12', null), arriveAt: kst('08:12') + s * 1000 }], at));
  assert.equal(sig(0), sig(20, 999));
  assert.notEqual(sig(0), sig(40));
});

test('rideLive stopsAway/total', () => {
  const r = { mode: 'bus' as const, label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9, busSeq: 6 };
  const p = rideLive(r, 0);
  assert.ok(p.kind === 'ride');
  assert.equal(p.stopsAway, 3);
  assert.equal(p.total, 6);
  const q = rideLive({ ...r, busSeq: null }, 0);
  assert.ok(q.kind === 'ride');
  assert.equal(q.stopsAway, null);
});

test('ring rides on wait and ride payloads and changes the sig', () => {
  const items = [w('A', 'x', '08:12', null)];
  const ring = { message: '🚶 지금 나가세요', again: { id: 7, plate: null } };
  const p = waitLive(items, 0, ring);
  assert.ok(p.kind === 'wait');
  assert.deepEqual(p.ring, ring);
  assert.notEqual(liveSig(p), liveSig(waitLive(items, 0)));
  assert.equal('ring' in waitLive(items, 0), false);
  const r = { mode: 'bus' as const, label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9, busSeq: 8 };
  const q = rideLive(r, 0, { message: '🚌 다음 정류장 강남역에서 내리세요' });
  assert.ok(q.kind === 'ride');
  assert.equal(q.ring?.message, '🚌 다음 정류장 강남역에서 내리세요');
  assert.notEqual(liveSig(q), liveSig(rideLive(r, 0)));
});

test('each line and a ride carry their own page; a new page (another bus) changes the sig', () => {
  const a = { ...w('A', 'x', '08:12', null), url: '/bus?route=1&p=P1&ride=1' };
  const p = waitLive([a], 0);
  assert.ok(p.kind === 'wait');
  assert.equal(p.items[0].url, '/bus?route=1&p=P1&ride=1');
  assert.notEqual(liveSig(p), liveSig(waitLive([{ ...a, url: '/bus?route=1&p=P2&ride=1' }], 0)));
  const r = { mode: 'bus' as const, label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9, busSeq: 8 };
  const q = rideLive({ ...r, url: '/bus?ride=1' }, 0);
  assert.ok(q.kind === 'ride');
  assert.equal(q.url, '/bus?ride=1');
  assert.equal('url' in rideLive(r, 0), false);
  assert.notEqual(liveSig(q), liveSig(rideLive(r, 0)));
});

const T = 1_000_000;
const end = { type: 'live' as const, kind: 'end' as const, at: 0 };

test('liveStep: first wait sends, nothing to end skips, same screen waits for the 2-minute keepalive', () => {
  const p = waitLive([w('A', 'x', '08:12', null)], 0);
  assert.equal(liveStep(undefined, p, T), 'send');
  assert.equal(liveStep(undefined, end, T), 'skip');
  const prev = { sig: liveSig(p), sentAt: T - 30_000, rangAt: null, items: [] };
  assert.equal(liveStep(prev, p, T), 'skip');
  assert.equal(liveStep({ ...prev, sentAt: T - 95_000 }, p, T), 'send'); // the phone drops it 6 min after the last update; reads come every 2 min
  assert.equal(liveStep({ ...prev, sentAt: T - 125_000 }, p, T, false), 'skip'); // not read this round: no stale keepalive
  assert.equal(liveStep({ ...prev, sig: 'other' }, p, T), 'send');
  assert.equal(liveStep({ ...prev, sig: 'end' }, end, T), 'skip');
  assert.equal(liveStep(prev, end, T), 'send');
});

test('liveStep after a ring: no quiet update for 60 s, no end push for 3 min (the phone drops it itself)', () => {
  const p = waitLive([w('A', 'x', '08:12', null)], 0);
  const rang = (ago: number) => ({ sig: 'other', sentAt: T - ago, rangAt: T - ago, items: [] });
  assert.equal(liveStep(rang(30_000), p, T), 'skip');
  assert.equal(liveStep(rang(70_000), p, T), 'send');
  assert.equal(liveStep(rang(100_000), end, T), 'mark');
  assert.equal(liveStep(rang(200_000), end, T), 'send');
  assert.equal(liveStep(rang(10_000), waitLive([w('A', 'x', '08:12', null)], 0, { message: 'm' }), T), 'send'); // a ring always goes
});

test('liveStep: a ride on screen outranks waits for 3 min; a ride replaces waits', () => {
  const ride = rideLive({ mode: 'bus', label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9, busSeq: 6 }, 0);
  const wait = waitLive([w('A', 'x', '08:12', null)], 0);
  const onRide = { sig: liveSig(ride), sentAt: T - 60_000, rangAt: null, items: null };
  assert.equal(liveStep(onRide, wait, T), 'skip');
  assert.equal(liveStep({ ...onRide, sentAt: T - 200_000 }, wait, T), 'send');
  assert.equal(liveStep({ sig: liveSig(wait), sentAt: T - 10_000, rangAt: null, items: [] }, ride, T), 'send');
});

test('liveStep: a round that misses the vehicle keeps the last ride position; text only when it was never known', () => {
  const r = { mode: 'bus' as const, label: '11-5', dest: '강남역', boardSeq: 3, destSeq: 9 };
  const known = liveSig(rideLive({ ...r, busSeq: 6 }, 0)), unknown = liveSig(rideLive({ ...r, busSeq: null }, 0));
  const missed = rideLive({ ...r, busSeq: null }, 0);
  assert.equal(liveStep({ sig: known, sentAt: T - 10_000, rangAt: null, items: null }, missed, T), 'skip');
  assert.equal(liveStep({ sig: known, sentAt: T - 200_000, rangAt: null, items: null }, missed, T), 'skip'); // no keepalive with a blank either
  assert.equal(liveStep(undefined, missed, T), 'send');
  assert.equal(liveStep({ sig: unknown, sentAt: T - 200_000, rangAt: null, items: null }, missed, T), 'send');
  assert.equal(liveStep({ sig: known, sentAt: T - 10_000, rangAt: null, items: null }, rideLive({ ...r, busSeq: null }, 0, { message: 'lost' }), T), 'send');
});

test('mergeWaits keeps unread due lines of this mode and live lines of the other, drops gone and past ones', () => {
  const now = kst('08:00');
  const bus = (id: number, at: string): LiveWait => ({ ...w(`b${id}`, `p${id}`, at, null), ref: { alertId: id } });
  const sub = (id: number, at: string): LiveWait => ({ ...w(`s${id}`, `q${id}`, at, null), mode: 'subway', ref: { subwayAlertId: id } });
  const stored = [bus(1, '08:10'), bus(2, '08:10'), bus(3, '08:10'), bus(4, '07:59'), sub(1, '08:10'), sub(2, '07:59')];
  // 1: due, not read → kept; 2: read → the fresh line; 3: no longer due → gone; 4: past; subway 1 kept, subway 2 past
  const out = mergeWaits(stored, [bus(2, '08:11')], 'bus', new Set([1, 2, 4]), new Set([2]), now);
  assert.deepEqual(out.map((i) => i.label).sort(), ['b1', 'b2', 's1']);
  assert.equal(out.find((i) => i.label === 'b2')!.arriveAt, kst('08:11'));
  assert.deepEqual(mergeWaits(null, [], 'bus', new Set(), new Set(), now), []);
});

test('mergeWaits never throws on a malformed live_state.items (it runs in the alert path)', () => {
  const now = kst('08:00');
  const fresh = [{ ...w('b1', 'p1', '08:10', null), ref: { alertId: 1 } }];
  const bad = [{ ...w('x', 'p', '08:10', null), ref: undefined }, null, 'x', { mode: 'bus' }];
  for (const stored of [bad, {}, 'x', 5] as any[]) {
    assert.deepEqual(mergeWaits(stored, fresh, 'bus', new Set([1]), new Set([1]), now), fresh);
  }
});

const arr = (o: Partial<Arrival>): Arrival => ({ routeId: 1, routeName: '11-5', routeDestName: '', staOrder: 20,
  locationNo1: 3, predictTimeSec1: 300, remainSeatCnt1: null, plateNo1: 'P1', locationNo2: 8, predictTimeSec2: 900, remainSeatCnt2: null, plateNo2: 'P2', ...o });
const alert = (o: Partial<AlertRow> = {}): AlertRow => ({ id: 9, routeId: 1, routeName: '11-5', stationName: '찬우물', threshold: 3, days: 127,
  startTime: '07:00', endTime: '09:00', active: true, lastNotifiedOn: null, ...o });

test('busWait: the watched bus as a lock-screen line, with the stop it is at', () => {
  const now = kst('08:00');
  assert.deepEqual(busWait(alert(), 2, [arr({ nowName1: '○○', nowName2: '△△' })], now), { mode: 'bus', label: '11-5', place: '찬우물', arriveAt: now + 300_000,
    leaveAt: null, stopsAway: 3, nowName: '○○', ref: { alertId: 9, setNo: 2, routeId: 1, plate: 'P1', staOrder: 20 } });
  assert.equal(busWait(alert({ skipPlate: 'P1' }), null, [arr({ nowName1: '○○', nowName2: '△△' })], now)!.nowName, '△△'); // the second bus's own
  assert.equal(busWait(alert(), null, [arr({})], now)!.nowName, null); // TAGO: no name
  assert.equal('setNo' in busWait(alert(), null, [arr({})], now)!.ref, false);
  // walk 7 min: the 5-minute bus can't be caught (a minute of slack, like decide), the next one can; leave 7 min before it
  const walk = busWait(alert({ leadMin: 7 }), null, [arr({})], now)!;
  assert.equal(walk.ref.plate, 'P2');
  assert.equal(walk.leaveAt, now + 900_000 - 420_000);
  assert.equal(busWait(alert({ skipPlate: 'P1' }), null, [arr({})], now)!.ref.plate, 'P2'); // 놓쳤어요
  assert.equal(busWait(alert({ kind: 'last' }), null, [arr({ last2: true })], now)!.ref.plate, 'P2');
  assert.equal(busWait(alert(), null, [arr({ routeId: 2 })], now), null);
  // a routine's extra bus, sooner than its own
  const also = busWait(alert({ alsoRoutes: [{ routeId: 2, routeName: '11-3', staOrder: 5 }] }), null,
    [arr({}), arr({ routeId: 2, routeName: '11-3', predictTimeSec1: 120 })], now)!;
  assert.equal(also.label, '11-3');
});

test('subwayWait: the next catchable train in the alert direction', () => {
  const now = kst('08:00');
  const train = (o: object) => ({ no: '1', dest: '잠실', kind: '일반', last: false, rawSec: 240, stops: 2, arriving: false, status: '2정거장 전', now: '이수', at: now, ...o });
  const lines: SubwayLine[] = [{ id: '1002', name: '2호선', color: '', directions: [{ updn: '내선', heading: '잠실', trains: [train({ rawSec: 20, now: '방배' }), train({})] }] }];
  const a: SubwayAlertRow = { id: 4, name: '강남', lineId: '1002', updn: '내선', heading: '잠실', kind: 'arrival', threshold: 2, leadMin: null, days: 127,
    startTime: '07:00', endTime: '09:00', active: true, lastNotifiedOn: null, skipHolidays: false, expressOnly: false };
  const x = subwayWait(a, null, lines, now)!;
  assert.equal(x.mode, 'subway');
  assert.equal(x.label, '2호선');
  assert.equal(x.place, '강남역 · 잠실 방면');
  assert.equal(x.arriveAt, now + 240_000);
  assert.equal(x.stopsAway, 2);
  assert.equal(x.nowName, '이수');
  assert.deepEqual(x.ref, { subwayAlertId: 4, plate: '1' }); // the train number: its page opens the 하차 picker for it, like the push
  assert.equal('plate' in subwayWait(a, null, [{ ...lines[0], directions: [{ ...lines[0].directions[0], trains: [train({ no: '' })] }] }], now)!.ref, false); // timetable
  assert.equal(subwayWait(a, null, [{ ...lines[0], directions: [{ ...lines[0].directions[0], trains: [train({ no: 'ends here', dest: '강남' }), train({ no: '2', rawSec: 500 })] }] }], now)!.ref.plate, '2');
  assert.equal(subwayWait({ ...a, updn: '외선' }, null, lines, now), null);
  assert.equal(subwayWait(a, null, null, now), null);
});

test('waitNexts: lines per user, an end only for a screen of wait lines, nothing for rung users', async () => {
  const { waitNexts } = await import('../worker/src/live.ts');
  const now = kst('08:00');
  const line = { ...w('A', 'x', '08:10', null), ref: { alertId: 1 } };
  const ride = liveSig(rideLive({ mode: 'bus', label: '11-5', dest: 'd', boardSeq: 1, destSeq: 5, busSeq: 2 }, 0));
  const u = (prev?: object) => ({ subs: [], prev: prev as any });
  const live = new Map([
    [1, u()], // fresh line read now
    [2, u({ sig: 's', sentAt: 0, rangAt: null, items: [line] })], // its alert is no longer due → end
    [3, u({ sig: ride, sentAt: 0, rangAt: null, items: null })], // on a ride: not a wait round's to end
    [4, u()], // rang this round
  ]);
  const waits = { mode: 'bus' as const, due: new Set([1]), read: new Set([1]), fresh: new Map([[1, [line]], [4, [line]]]) };
  const out = waitNexts(waits, live, new Set([4]), now);
  assert.deepEqual(out.map((n) => [n.userId, n.p.kind, n.fresh ?? null]), [[1, 'wait', true], [2, 'end', null]]);
});

test('busWait: a route that passes my stop twice → the bus of my pass', () => {
  const rows = [arr({ staOrder: 20, plateNo1: 'A' }), arr({ staOrder: 60, plateNo1: 'B' })];
  assert.equal(busWait(alert({ staOrder: 60 }), null, rows, kst('08:00'))!.ref.plate, 'B');
});
