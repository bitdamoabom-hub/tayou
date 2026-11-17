import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagoItems, parseRouteList, parseTagoRouteStops, seqAt } from '../lib/tago.ts';

// Trimmed from real TAGO responses (2026-11-17).
const ok = (item: unknown) => ({ response: { header: { resultCode: '00' }, body: { items: item === undefined ? '' : { item }, totalCount: 1 } } });

test('route list strips GGB and keeps the city', () => {
  const json = ok([{ endnodenm: '롯데백화점.범계역', routeid: 'GGB200000006', routeno: 300, routetp: '일반버스', startnodenm: '수월암리공단' }]);
  assert.deepEqual(parseRouteList(json, 31010), [
    { routeId: 200000006, cityCode: 31010, routeNo: '300', routeTp: '일반버스', startNode: '수월암리공단', endNode: '롯데백화점.범계역' },
  ]);
});

test('TAGO route stops strip GGB', () => {
  const json = ok([
    { nodeid: 'GGB228001174', nodenm: '사색의광장', nodeord: 1, routeid: 'GGB200000115' },
    { nodeid: 'GGB121000929', nodenm: '교대역', nodeord: 2, routeid: 'GGB200000115' },
  ]);
  assert.deepEqual(parseTagoRouteStops(json), [{ seq: 1, stationId: 228001174 }, { seq: 2, stationId: 121000929 }]);
  assert.deepEqual(parseTagoRouteStops(ok({ nodeid: 'GGB228001174', nodeord: 1 })), [{ seq: 1, stationId: 228001174 }]); // one item comes unwrapped
});

test('seqAt prefers sta_order, else the first pass', () => {
  const s = [{ seq: 3, stationId: 7 }, { seq: 40, stationId: 7 }, { seq: 4, stationId: 8 }];
  assert.equal(seqAt(s, 7, 41), 40);
  assert.equal(seqAt(s, 7, null), 3);
  assert.equal(seqAt(s, 9, 3), null);
});

test('tagoItems returns null on an error code and [] for no items', () => {
  assert.equal(tagoItems({ response: { header: { resultCode: '30' } } }), null);
  assert.equal(tagoItems('not json'), null);
  assert.deepEqual(tagoItems(ok(undefined)), []);
});
