import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canPrefillRoutine, tripToRoutinePrefill } from '../lib/trip-routine.ts';
import { rankOptions } from '../lib/trip-options.ts';
import type { DirectOption } from '../lib/direct-route.ts';
import type { Trip } from '../lib/transit-trips.ts';

const busBoard = (id: string, routeId = '100', routeName = '100') =>
  ({ kind: 'bus' as const, region: 'seoul' as const, stationId: id, stationName: `정류장${id}`, routeId, routeName });
const subBoard = (name: string) =>
  ({ kind: 'subway' as const, name, lineId: '1002', updn: '내선', heading: '시청' });

test('tripToRoutinePrefill: direct bus option with extra routes and resolved stop seqs', () => {
  const d = rankOptions([{
    key: 'd', board: busBoard('10'), off: { name: '종로', lng: 126.99, lat: 37.57 },
    walkIn: 310, ride: 600, walkOut: 120, stops: 5, path: [[126.97, 37.55], [126.99, 37.57]],
    routes: [{ routeId: '100', routeName: '100' }, { routeId: '143', routeName: '143' }],
  } as DirectOption], [], () => null)[0];

  assert.equal(canPrefillRoutine(d), true);
  assert.equal(tripToRoutinePrefill(d, new Map()), null); // missing boardSeq

  const pre = tripToRoutinePrefill(d, new Map([[0, { boardSeq: 12, offSeq: 17, also: [{ routeId: '143', routeName: '143', staOrder: 8 }] }]]))!;
  assert.equal(pre.kind, 'bus');
  assert.equal(pre.walkMin, 5);
  assert.equal(pre.staOrder, 12);
  assert.deepEqual(pre.dest, { name: '종로', seq: 17 });
  assert.deepEqual(pre.alsoRoutes, [{ routeId: 143, routeName: '143', staOrder: 8 }]);
  assert.equal(pre.transfer, null);
});

test('tripToRoutinePrefill: 2-leg bus → subway transfer builds transfer object', () => {
  const tr = rankOptions([], [{
    key: 't', walkIn: 180, legs: [
      { board: busBoard('10'), off: { name: '사당역', lng: 126.98, lat: 37.47 }, ride: 400, stops: 4, headway: 600, walkAfter: 190, path: [[126.97, 37.45], [126.98, 37.47]] },
      { board: subBoard('사당'), off: { name: '강남', lng: 127.02, lat: 37.49 }, ride: 600, stops: 4, headway: 300, walkAfter: 120, path: [[126.98, 37.47], [127.02, 37.49]] },
    ],
  } as Trip], () => null)[0];

  assert.equal(canPrefillRoutine(tr), true);
  const pre = tripToRoutinePrefill(tr, new Map([[0, { boardSeq: 5, offSeq: 9 }]]))!;
  assert.equal(pre.kind, 'bus');
  assert.equal(pre.dest, null);
  assert.equal(pre.transfer?.off.name, '사당역');
  assert.equal(pre.transfer?.off.seq, 9);
  assert.equal(pre.transfer?.walk, 4);
  assert.equal(pre.transfer?.next.kind, 'subway');
  assert.deepEqual(pre.transfer?.dest, { name: '강남', seq: null });
});

test('canPrefillRoutine: rejects 3-leg trips', () => {
  const tr3 = rankOptions([], [{
    key: 't3', walkIn: 60, legs: [
      { board: subBoard('A'), off: { name: 'B', lng: 0, lat: 0 }, ride: 120, stops: 1, headway: 300, walkAfter: 60, path: [[0, 0], [0, 0]] },
      { board: subBoard('B'), off: { name: 'C', lng: 0, lat: 0 }, ride: 120, stops: 1, headway: 300, walkAfter: 60, path: [[0, 0], [0, 0]] },
      { board: subBoard('C'), off: { name: 'D', lng: 0, lat: 0 }, ride: 120, stops: 1, headway: 300, walkAfter: 60, path: [[0, 0], [0, 0]] },
    ],
  } as Trip], () => null)[0];
  assert.equal(canPrefillRoutine(tr3), false);
  assert.equal(tripToRoutinePrefill(tr3, new Map()), null);
});
