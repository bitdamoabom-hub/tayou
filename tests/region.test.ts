import { test } from 'node:test';
import assert from 'node:assert/strict';
import { djId, djSrc, fromTagoId, isDaejeonId, searchCity, placeShown, isRegion, regionOf, toTagoId, stopKeyOf } from '../lib/region.ts';
import { parseBusFavPost } from '../lib/favorites-input.ts';
import { parseTransfer } from '../lib/routine-transfer.ts';
import { linkedStop } from '../lib/my-bus.ts';
import { dongPlace, inArea, parsePlace } from '../lib/community.ts';
import { regionFor } from '../lib/direct-route.ts';

test('a new city keeps its ids behind its city code; Gyeonggi and Seoul ids stay as they are', () => {
  assert.equal(djId('8003054'), 250008003054);
  assert.equal(djSrc(250008003054), '8003054');
  assert.equal(djSrc('250030300037'), '30300037');
  assert.equal(fromTagoId('DJB8003054'), 250008003054);
  assert.equal(fromTagoId('GGB228000677'), 228000677);
  assert.equal(toTagoId(250030300037), 'DJB30300037');
  assert.equal(toTagoId(228000677), 'GGB228000677');
  for (const other of ['SJB293000001', '', undefined]) assert.ok(Number.isNaN(fromTagoId(other))); // a city we don't have
  assert.match(String(djId('1')), /^\d{6,12}$/); // what every API route checks
});

test('a Daejeon id is told from 9-digit ones', () => {
  assert.equal(isDaejeonId('250008003054'), true);
  assert.equal(isDaejeonId(250030300037), true);
  for (const id of ['228000677', '121000009', 250000001, '100100118']) assert.equal(isDaejeonId(id), false);
});

test('regions at the boundary, and the one a stop row reads', () => {
  for (const r of ['gg', 'seoul', 'dj']) assert.equal(isRegion(r), true);
  for (const r of ['', 'xx', null, 'DJ']) assert.equal(isRegion(r), false);
  assert.equal(regionOf(['gg', 'seoul']), 'seoul'); // an id shared by both is one stop
  assert.equal(regionOf(['gg']), 'gg');
  assert.equal(regionOf(['dj']), 'dj');
  assert.deepEqual(stopKeyOf('dj:250008003054'), { region: 'dj', id: '250008003054' });
  assert.deepEqual(stopKeyOf('gg:228000677'), { region: 'gg', id: '228000677' });
  for (const k of ['xx:228000677', 'dj:12', 'near', null]) assert.equal(stopKeyOf(k), null);
});

// Each of these once listed 서울·경기 by hand: a Daejeon stop must pass wherever one is taken from a person or a link.
test('a Daejeon stop passes every boundary', () => {
  const id = '250008003054';
  assert.equal(parseBusFavPost({ stops: [{ region: 'dj', id }] }).ok, true);
  assert.equal(parseBusFavPost({ stops: [{ region: 'xx', id }] }).ok, false);
  const off = { name: '서대전네거리역', seq: 9, lng: 127.41, lat: 36.32 };
  const next = { kind: 'bus', region: 'dj', stationId: id, stationName: '대전역', routeId: '250030300037', routeName: '102' };
  assert.equal(parseTransfer({ off, walk: 3, next }, { kind: 'bus', staOrder: 1 }).ok, true);
  assert.equal(parseTransfer({ off, walk: 3, next: { ...next, region: 'xx' } }, { kind: 'bus', staOrder: 1 }).ok, false);
  assert.equal(linkedStop(new URLSearchParams({ stop: `dj:${id}`, name: '대전역', at: '127.43,36.33' }))?.region, 'dj');
  assert.deepEqual(parsePlace(`bus_stop:dj:${id}`), { kind: 'bus_stop', mode: 'bus' });
  assert.equal(parsePlace(`bus_stop:xx:${id}`), null);
  assert.equal(regionFor({ regions: ['dj'] }, false), 'dj');
  assert.equal(regionFor({ regions: ['seoul', 'gg'] }, false), 'gg');
  assert.equal(regionFor({ regions: ['seoul', 'gg'] }, true), 'seoul');
});

test('map reports: Daejeon is in, the towns between it and 경기 are not', () => {
  assert.ok(inArea({ lat: 36.3504, lng: 127.3845 })); // 대전시청
  assert.ok(!inArea({ lat: 36.8151, lng: 127.1139 })); // 천안
  assert.equal(dongPlace([{ region_type: 'B', code: '3017011200', region_1depth_name: '대전광역시', region_2depth_name: '서구', region_3depth_name: '둔산동' }])?.area, '대전 서구 둔산동');
});

const DAEJEON = [{ lat: 36.3504, lng: 127.3848 }, { lat: 36.4500, lng: 127.4290 }, { lat: 36.2890, lng: 127.3980 }]; // 시청, 신탄진, 오월드
// 서울역, 수원역, 평택역, 천안역, 신창역 (the southernmost station on the Seoul network), 인천 강화, 연천
const CAPITAL = [{ lat: 37.5547, lng: 126.9707 }, { lat: 37.2660, lng: 127.0002 }, { lat: 36.9907, lng: 127.0853 }, { lat: 36.8099, lng: 127.1465 },
  { lat: 36.7695, lng: 126.9510 }, { lat: 37.7470, lng: 126.4878 }, { lat: 38.1007, lng: 127.0744 }];
const ELSEWHERE = [{ lat: 35.1152, lng: 129.0422 }, { lat: 36.6424, lng: 127.4890 }, { lat: 35.1595, lng: 126.8526 }]; // 부산역, 청주시청, 광주

test('someone in Daejeon searches Daejeon only, on the Seoul network everything but Daejeon; elsewhere or with no position, everything', () => {
  for (const p of DAEJEON) assert.equal(searchCity(p), '&city=dj');
  for (const p of CAPITAL) assert.equal(searchCity(p), '&city=cap');
  for (const p of [...ELSEWHERE, null]) assert.equal(searchCity(p), '');
});

test('places follow the same rule', () => {
  const all = [DAEJEON[0], CAPITAL[0], ELSEWHERE[0]];
  assert.deepEqual(all.filter(placeShown(DAEJEON[1])), [DAEJEON[0]]);
  assert.deepEqual(all.filter(placeShown(CAPITAL[1])), [CAPITAL[0], ELSEWHERE[0]]);
  for (const me of [ELSEWHERE[0], null]) assert.deepEqual(all.filter(placeShown(me)), all);
});
