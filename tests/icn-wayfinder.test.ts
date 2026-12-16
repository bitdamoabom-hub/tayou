import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateAnchorFromGps, guideFromGate } from '../lib/travel/icn-wayfinder.ts';

test('estimateAnchorFromGps projects along T1 East-West axis and rejects poor accuracy or distant coords', () => {
  const east = estimateAnchorFromGps('T1', { lat: 37.4503, lng: 126.4545 }, 25);
  assert.equal(east?.anchor.id, 'T1_A');
  const west = estimateAnchorFromGps('T1', { lat: 37.4475, lng: 126.4488 }, 35);
  assert.equal(west?.anchor.id, 'T1_F');
  const poorAcc = estimateAnchorFromGps('T1', { lat: 37.4489, lng: 126.4516 }, 250);
  assert.equal(poorAcc, null);
  assert.equal(estimateAnchorFromGps('T1', { lat: 37.4489, lng: 126.4516 }, Number.NaN), null);
  assert.equal(estimateAnchorFromGps('T1', { lat: 37.4489, lng: 126.4516 }, -5), null);
  assert.equal(estimateAnchorFromGps('T1', { lat: 37.4489, lng: 126.4516 }, null), null);
  const farAway = estimateAnchorFromGps('T1', { lat: 37.5608, lng: 126.9857 }, 15);
  assert.equal(farAway, null);
});

test('guideFromGate produces accurate door, direction, floor, and platform instructions for T1 & T2', () => {
  // T1 Hall F (Exits 11-14) -> Bus 6001 (Exit 5, Stop 5B): walk toward lower exit numbers on 1F
  const fTo6001 = guideFromGate('T1', 'T1_F', 'bus_6001');
  assert.equal(fTo6001.useExit, '5');
  assert.equal(fTo6001.finalPlatform, '1F Stop 5B');
  assert.equal(fTo6001.hallDirection, 'lower_exit');
  assert.equal(fTo6001.goDownToB1, false);
  assert.ok(fTo6001.walkM >= 300);

  // T1 Hall A (Exits 1-2) -> AREX Express: walk toward higher exit numbers (Center 6-8), then down to B1
  const aToArex = guideFromGate('T1', 'T1_A', 'arex_express');
  assert.equal(aToArex.hallDirection, 'higher_exit');
  assert.equal(aToArex.goDownToB1, true);
  assert.equal(aToArex.finalPlatform, 'B1 Orange Gate');

  // T2 Hall B -> Bus 6001: T2 bus terminal is indoors on B1 (Gate 29), never outside on 1F
  const t2Bus = guideFromGate('T2', 'T2_B', 'bus_6001');
  assert.equal(t2Bus.goDownToB1, true);
  assert.equal(t2Bus.finalFloor, 'B1');
  assert.equal(t2Bus.finalPlatform, 'B1 Gate 29');
  assert.ok(t2Bus.naverUrl.startsWith('https://m.map.naver.com/'));
});
