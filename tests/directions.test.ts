import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directions, type DirStop, type Reach } from '../lib/directions.ts';

const me = { lat: 37.43, lng: 126.99 };
const here: DirStop = { id: 'a', name: '이쪽', region: 'seoul', d: 40, lat: 37.4301, lng: 126.99 };
const across: DirStop = { id: 'b', name: '길 건너', region: 'seoul', d: 60, lat: 37.4299, lng: 126.99 };
const north = { lat: 37.48, lng: 126.99 }, north2 = { lat: 37.50, lng: 126.995 }, south = { lat: 37.39, lng: 126.99 }, near = { lat: 37.432, lng: 126.99 };
const r = (routeId: string, stop: DirStop, hub: string, hubAt: typeof north, hops = 5): Reach => ({ routeId, routeNo: routeId, stop, hub, hubAt, hops });

test('directions: one way per bearing, named by the hub most buses reach, boarding where those buses stop', () => {
  const ways = directions(me, [
    r('540', here, '사당', north), r('777', here, '사당', north, 9), r('540', here, '이수', north2, 8), r('777', here, '이수', north2, 12),
    r('11', across, '안양', south), r('540', here, '바로옆', near), // a hub 200 m away is where I am already
  ]);
  assert.equal(ways.length, 2);
  assert.deepEqual(ways[0].hubs, ['사당', '이수']);
  assert.equal(ways[0].stop.id, 'a');
  assert.deepEqual(ways[0].routes.map(x => x.no), ['540', '777']); // soonest-reaching first
  assert.deepEqual(ways[0].to, { ...north, name: '사당' });
  assert.deepEqual(ways[1].hubs, ['안양']);
  assert.equal(ways[1].stop.id, 'b');
});

test('directions: a way per bearing; a lone-route hub does not join a way; nothing reachable → none', () => {
  const east = { lat: 37.43, lng: 127.05 }, west = { lat: 37.43, lng: 126.93 };
  const ways = directions(me, [r('1', here, 'N', north), r('2', here, 'S', south), r('3', here, 'E', east), r('4', here, 'W', west), r('1', here, 'N2', north2)]);
  assert.deepEqual(ways.map(w => w.key).sort(), ['E', 'N', 'S', 'W']);
  assert.ok(!ways.some(w => w.hubs.includes('N2'))); // one route only: joins no way
  assert.deepEqual(directions(me, []), []);
});

test('directions: one button per way: the same hub from another stop is not repeated, a way only that stop has still shows', () => {
  const corner: DirStop = { ...here, id: 'c', name: '모퉁이', d: 120 };
  const ways = directions(me, [
    r('540', here, '사당', north), r('777', here, '사당', north), r('777', here, '이수', north2), r('5', here, '사당', north), r('5', corner, '사당', north), r('9', corner, '이수', north2), r('7', corner, '과천', south), r('7', across, '과천', south),
  ]);
  assert.deepEqual(ways.map(w => [w.key, w.stop.id, w.routes.map(x => x.no)]), [['사당', 'a', ['540', '777', '5']], ['과천', 'b', ['7']], ['이수', 'c', ['9']]]);
  assert.deepEqual(ways.map(w => w.hubs), [['사당', '이수'], ['과천'], ['이수']]);
});

test('pickSubway: nearest station whose train reaches a hub, the short way round', async () => {
  const { pickSubway } = await import('../lib/directions.ts');
  const c = (name: string, updn: string, d: number, ahead: string[]) => ({ name, line: '1002', updn, heading: ahead[0], d, exit: null, lng: 127, lat: 37.5, ahead });
  const got = pickSubway(['강남', '역삼'], [
    c('먼역', '내선', 900, ['역삼', '강남']),
    c('을지로입구', '외선', 300, ['a', 'b', 'c', '강남']),
    c('을지로입구', '내선', 300, ['x', '역삼']),
    c('딴데', '상행', 100, ['y']),
  ]);
  assert.equal(got?.name, '을지로입구');
  assert.equal(got?.updn, '내선');
  assert.equal(got?.stops, 2);
  assert.equal(got?.hub, '역삼');
  assert.equal(pickSubway(['없음'], [c('a', '상행', 10, ['b'])]), null);
});
