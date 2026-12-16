import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfflineBusLive,
  parseAirportBusRoute,
  summarizeAirportBusLive,
} from '../lib/travel/airport-bus-live.ts';
import type { BusPos, RouteStop } from '../lib/bus-position.ts';
import type { Arrival } from '../lib/alert-logic.ts';

const SAMPLE_STOPS: RouteStop[] = [
  { seq: 1, id: '161000612', name: '인천공항T2-B1층', x: 126.433, y: 37.468 },
  { seq: 2, id: '161000535', name: '인천공항1층입국장', x: 126.451, y: 37.448 },
  { seq: 3, id: '161000999', name: 'GS주유소(가상)', x: 126.476, y: 37.441 },
  { seq: 24, id: '101000263', name: '서울역9번출구.서울스퀘어빌딩앞', x: 126.973, y: 37.555 },
  { seq: 59, id: '161000500', name: '공항입구JC', x: 126.508, y: 37.506 },
  { seq: 61, id: '161000325', name: '인천공항T1-3층', x: 126.449, y: 37.443 },
  { seq: 62, id: '161000611', name: '인천공항T2-3층', x: 126.433, y: 37.468 },
];

test('parseAirportBusRoute normalizes 6001, 6702, N6701 and defaults to 6001', () => {
  assert.equal(parseAirportBusRoute('6001'), '6001');
  assert.equal(parseAirportBusRoute('6702'), '6702');
  assert.equal(parseAirportBusRoute('n6701'), 'N6701');
  assert.equal(parseAirportBusRoute('unknown'), '6001');
  assert.equal(parseAirportBusRoute(null), '6001');
});

test('summarizeAirportBusLive detects T2->T1 en-route bus and live ETA for T1 travelers', () => {
  const buses: BusPos[] = [
    { plate: '서울70사8263', seq: 1, at: false, seats: null, crowd: null, low: false },
    { plate: '서울70사8268', seq: 3, at: false, seats: null, crowd: null, low: false },
    { plate: '서울70사8270', seq: 61, at: false, seats: null, crowd: null, low: false },
  ];
  const arrivals: Arrival[] = [
    {
      routeId: 100100412, routeName: '6001', routeDestName: '동대문', staOrder: 2,
      locationNo1: 1, predictTimeSec1: 471, remainSeatCnt1: null, plateNo1: '서울70사8263', last1: false,
      locationNo2: 2, predictTimeSec2: 780, remainSeatCnt2: null, plateNo2: null, last2: false,
    },
  ];
  const s = summarizeAirportBusLive({ routeNo: '6001', terminal: 'T1', buses, stops: SAMPLE_STOPS, stationArrivals: arrivals });
  assert.equal(s.live, true);
  assert.equal(s.status, 'en_route_t1');
  assert.equal(s.etaMin, 8);
  assert.equal(s.nearestStopsAway, 1);
  assert.equal(s.nearestPlateTail, '8263');
  assert.equal(s.atT2Count, 1);
  assert.equal(s.headingSeoulCount, 1);
  assert.equal(s.approachingCount, 1);
  assert.equal(s.busTarget.routeId, '100100412');
  assert.equal(s.busTarget.stationId, '161000535');
});

test('summarizeAirportBusLive reports T2 waiting buses and turnaround approaching buses accurately', () => {
  const busesAtT2: BusPos[] = [
    { plate: '서울71사2389', seq: 1, at: true, seats: null, crowd: null, low: false },
    { plate: '서울71사2278', seq: 1, at: false, seats: null, crowd: null, low: false },
  ];
  const sWait = summarizeAirportBusLive({ routeNo: '6001', terminal: 'T2', buses: busesAtT2, stops: SAMPLE_STOPS });
  assert.equal(sWait.status, 'at_t2_waiting');
  assert.equal(sWait.atT2Count, 2);
  assert.equal(sWait.nearestStopsAway, 0);

  const busesReturning: BusPos[] = [
    { plate: '서울70사8270', seq: 59, at: false, seats: null, crowd: null, low: false },
  ];
  const sTurn = summarizeAirportBusLive({ routeNo: '6001', terminal: 'T2', buses: busesReturning, stops: SAMPLE_STOPS });
  assert.equal(sTurn.status, 'turning_around');
  assert.equal(sTurn.nearestStopName, '공항입구JC');
  assert.equal(sTurn.nearestStopsAway, 4);

  const sNone = summarizeAirportBusLive({ routeNo: 'N6701', terminal: 'T2', buses: [], stops: [] });
  assert.equal(sNone.status, 'no_bus');
  assert.equal(sNone.runningCount, 0);

  const offline = buildOfflineBusLive('6702', 'T1');
  assert.equal(offline.live, false);
  assert.equal(offline.routeId, '100100573');
});
