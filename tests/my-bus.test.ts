import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busKey, linkedStop, stopHref, watches, pickMyBus, pickStartStop, stripRows, stripShape, splitNoInfo, heroBus, roadBuses } from '../lib/my-bus.ts';
import type { Arrival } from '../lib/alert-logic.ts';
import type { AlertItem } from '../lib/alerts-client.ts';
import type { RouteStop } from '../lib/bus-position.ts';

const arr = (routeId: number, sec: number | null, loc: number | null): Arrival => ({
  routeId, routeName: String(routeId), routeDestName: '종점', staOrder: 5,
  locationNo1: loc, predictTimeSec1: sec, remainSeatCnt1: null, plateNo1: null,
  locationNo2: null, predictTimeSec2: null, remainSeatCnt2: null, plateNo2: null,
});
const alert = (routeId: number, o: Partial<AlertItem> = {}): AlertItem => ({
  id: String(routeId), region: 'seoul', station_id: '122000212', station_name: '집 앞', route_id: String(routeId), route_name: String(routeId),
  threshold: 3, days: 31, start_time: '08:00:00', end_time: '09:00:00', active: true, last_notified_on: null, once_on: null,
  lead_min: null, min_seats: null, skip_holidays: false, kind: 'arrival', ...o,
});
const stop = { region: 'seoul', id: '122000212' };
const A = arr(1, 120, 2), B = arr(2, 600, 6), NONE = arr(3, null, null);

test('pickMyBus: a watching alert for this stop wins over a sooner bus', () => {
  const p = pickMyBus([A, B], stop, [alert(2)]);
  assert.equal(p?.arrival.routeId, 2);
  assert.equal(p?.reason, 'alert');
  assert.equal(p?.alert?.id, '2');
});

test('pickMyBus: alerts on another stop and 막차 alerts are ignored', () => {
  assert.equal(pickMyBus([A, B], stop, [alert(2, { station_id: '999' })])?.reason, 'soonest');
  assert.equal(pickMyBus([A, B], stop, [alert(2, { kind: 'last' })])?.reason, 'soonest');
});

test('pickMyBus: the pinned route beats the soonest, unless it has no info', () => {
  assert.deepEqual([pickMyBus([A, B], { ...stop, pinned: 2 }, [])?.arrival.routeId, pickMyBus([A, B], { ...stop, pinned: 2 }, [])?.reason], [2, 'pinned']);
  assert.equal(pickMyBus([A, NONE], { ...stop, pinned: 3 }, [])?.arrival.routeId, 1);
});

test('pickMyBus: soonest by seconds, then by stops; nothing with info → null', () => {
  assert.equal(pickMyBus([B, A], stop, [])?.arrival.routeId, 1);
  assert.equal(pickMyBus([arr(4, null, 7), arr(5, null, 3)], stop, [])?.arrival.routeId, 5);
  assert.equal(pickMyBus([NONE], stop, []), null);
});

test('pickStartStop: the favorite with a watching alert', () => {
  const favs = [{ region: 'gg', id: '1' }, { region: 'seoul', id: '122000212' }];
  assert.equal(pickStartStop(favs, [alert(2)]), 'seoul:122000212');
  assert.equal(pickStartStop(favs, []), null);
});

test('stripRows: every stop when close, a gap row when far', () => {
  const stops: RouteStop[] = Array.from({ length: 12 }, (_, i) => ({ seq: i + 1, id: String(i + 1), name: `s${i + 1}`, x: 0, y: 0 }));
  const near = stripRows(stops, 7, 10);
  assert.equal(near.length, 4);
  assert.deepEqual(near.at(-1), { kind: 'stop', stop: stops[9], mine: true });
  const far = stripRows(stops, 1, 10);
  assert.deepEqual(far.map(r => (r.kind === 'gap' ? `gap${r.count}` : r.stop.name)), ['s1', 'gap6', 's8', 's9', 's10']);
});

test('splitNoInfo: keeps order and moves routes with no info out', () => {
  const { live, noInfo } = splitNoInfo([B, NONE, A]);
  assert.deepEqual(live.map(a => a.routeId), [2, 1]);
  assert.deepEqual(noInfo.map(a => a.routeId), [3]);
});

test("heroBus: the arrival's plate, else the bus whose stops-left matches the arrival, else the nearest", () => {
  const coming = [{ plate: 'A', left: 1 }, { plate: 'B', left: 4 }];
  assert.equal(heroBus(coming, 'B', 1)?.plate, 'B');
  assert.equal(heroBus(coming, '서울74사1234', 4)?.plate, 'B');
  assert.equal(heroBus(coming, null, null)?.plate, 'A');
  assert.equal(heroBus([], 'A', 1), null);
});

test('stripShape: the row kinds stripRows will draw, from the stops-left alone', () => {
  const stops: RouteStop[] = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, id: String(i + 1), name: `s${i + 1}`, x: 0, y: 0 }));
  for (const loc of [0, 1, 3, 5, 6, 9, 15]) assert.deepEqual(stripShape(loc), stripRows(stops, 20 - loc, 20).map(r => r.kind), `loc ${loc}`);
});

test('roadBuses: one chip per stop count within reach, nearest first, the picked bus fronting its group', () => {
  const C = arr(4, 100, 2), FAR = arr(5, 900, 5), AT = arr(6, 30, 0);
  const r = roadBuses([B, A, C, FAR, NONE, AT], 4, 4);
  assert.deepEqual(r.map(x => [x.a.routeId, x.n, x.more]), [[6, 0, 0], [4, 2, 1]]);
  assert.deepEqual(roadBuses([A, C], 4, null).map(x => [x.a.routeId, x.more]), [[1, 1]]);
});

test('soonBuses: the 5 soonest, ★ route first, alert routes kept even past 5', async () => {
  const { soonBuses } = await import('../lib/my-bus.ts');
  const list = [arr(10, 900, 9), arr(11, 60, 1), arr(12, 300, 3), arr(13, 120, 2), arr(14, 500, 5), arr(15, 700, 7), arr(16, 800, 8)];
  assert.deepEqual(soonBuses(list, undefined, new Set()).map(a => a.routeId), [11, 13, 12, 14, 15]);
  assert.deepEqual(soonBuses(list, 16, new Set()).map(a => a.routeId), [16, 11, 13, 12, 14]);
  assert.deepEqual(soonBuses(list, undefined, new Set([10])).map(a => a.routeId), [11, 13, 12, 14, 15, 10]);
  assert.deepEqual(soonBuses(list.slice(0, 2), undefined, new Set()).map(a => a.routeId), [11, 10]);
});

test('pickMyBus: 알림 추가 노선이 더 빨리 오면 그 버스', () => {
  const main = arr(143, 480, 5), also = arr(6512, 180, 2);
  const a = alert(143, { also_routes: [{ routeId: 6512, routeName: '6512', staOrder: 4 }] });
  const p = pickMyBus([main, also], stop, [a]);
  assert.equal(p?.arrival.routeId, 6512);
  assert.equal(p?.reason, 'alert');
  assert.equal(p?.alert?.id, '143');
});

test('watches: 알림의 본 노선이나 추가 노선이면 true', () => {
  const a = alert(143, { also_routes: [{ routeId: 6512, routeName: '6512', staOrder: 4 }] });
  assert.deepEqual([watches(a, 143), watches(a, 6512), watches(a, 999), watches(alert(143, { also_routes: null as any }), 6512)], [true, true, false, false]);
});

test('pickMyBus: the bus tapped in the stop sheet comes first, even with no arrival info', () => {
  assert.deepEqual([pickMyBus([A, B], stop, [], busKey(B))].map(p => [p?.arrival.routeId, p?.reason]), [[2, 'picked']]);
  assert.deepEqual([pickMyBus([A, B, NONE], stop, [alert(1)], busKey(NONE))].map(p => [p?.arrival.routeId, p?.reason]), [[3, 'picked']]);
  assert.equal(pickMyBus([A, B], stop, [], busKey(A))?.reason, 'soonest'); // already the one: its reason says more
  assert.equal(pickMyBus([A, B], stop, [], '999-1')?.arrival.routeId, 1); // not at this stop (any more)
});

test('stopHref → linkedStop: the stop and the tapped bus survive the link; a bad or plain link gives no stop', () => {
  const s = { region: 'seoul' as const, id: '220000028', name: '찬우물', mobile_no: '37012', lng: 126.984, lat: 37.4148, toward: '과천지식정보타운&린파밀리에' };
  const href = stopHref(s, A), q = new URLSearchParams(href.split('?')[1]);
  assert.ok(href.startsWith('/buses?'));
  assert.equal(q.get('stop'), 'seoul:220000028');
  assert.equal(q.get('bus'), busKey(A));
  assert.deepEqual(linkedStop(q), s);
  assert.deepEqual(linkedStop(new URLSearchParams(stopHref({ ...s, mobile_no: null, toward: undefined }, A).split('?')[1])), { ...s, mobile_no: null, toward: null });
  assert.equal(linkedStop(new URLSearchParams('stop=gg:200000078')), null); // a home favorite card
  for (const [k, v] of [['stop', 'seoul:../x'], ['stop', 'busan:220000028'], ['at', 'a,b'], ['at', '']]) {
    const bad = new URLSearchParams(q); bad.set(k, v);
    assert.equal(linkedStop(bad), null);
  }
});
