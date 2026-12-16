import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMapRoute, terminalMapSpec } from '../lib/travel/icn-map-data.ts';

test('terminalMapSpec provides complete 1F & B1 POIs for both T1 and T2', () => {
  const t1 = terminalMapSpec('T1');
  const t2 = terminalMapSpec('T2');
  assert.equal(t1.anchors.length, 6);
  assert.equal(t2.anchors.length, 3);
  // T1 6001 bus is 1F outside; T2 6001 bus is B1 indoors!
  assert.equal(t1.pois.find(p => p.id === 'bus_6001')?.floor, '1F');
  assert.equal(t1.pois.find(p => p.id === 'bus_6001')?.outside, true);
  assert.equal(t2.pois.find(p => p.id === 'bus_6001')?.floor, 'B1');
  assert.equal(t2.pois.find(p => p.id === 'bus_6001')?.outside, false);
  // Both terminals include SIM, ATM, preloaded Transit Card, 24h store, luggage, and rest pins
  for (const id of ['sim', 'atm', 'card', 'store', 'bag', 'rest', 'arex_express', 'arex_allstop', 'taxi'] as const) {
    assert.ok(t1.pois.some(p => p.id === id), `T1 missing ${id}`);
    assert.ok(t2.pois.some(p => p.id === id), `T2 missing ${id}`);
  }
  assert.equal(t1.pois.find(p => p.id === 'card')?.floor, 'B1');
  assert.equal(t2.pois.find(p => p.id === 'card')?.floor, 'B1');
});

test('buildMapRoute draws valid SVG paths for 1F->1F outdoor, 1F->1F indoor, and 1F->B1 cross-floor transitions', () => {
  // T1 Hall A -> 6001 Bus (1F outside)
  const rBus = buildMapRoute('T1', 'T1_A', 'bus_6001', '1F');
  assert.equal(rBus.needsB1, false);
  assert.ok(rBus.svgPath.startsWith('M '));
  assert.ok(rBus.points.length >= 3);
  assert.ok(rBus.walkMin >= 2);

  // T2 Hall B -> AREX All-Stop (B1): 1F view guides to B1 central escalator; B1 view guides from escalator to Blue Gate!
  const rArex1F = buildMapRoute('T2', 'T2_B', 'arex_allstop', '1F');
  assert.equal(rArex1F.needsB1, true);
  assert.equal(rArex1F.points.at(-1)?.x, terminalMapSpec('T2').hub1F.x);

  const rArexB1 = buildMapRoute('T2', 'T2_B', 'arex_allstop', 'B1');
  assert.equal(rArexB1.needsB1, true);
  assert.equal(rArexB1.points[0].x, terminalMapSpec('T2').hubB1.x);
  assert.equal(rArexB1.points.at(-1)?.x, terminalMapSpec('T2').pois.find(p => p.id === 'arex_allstop')?.x);

  // T1 Hall C -> SIM booth (1F indoor)
  const rSim = buildMapRoute('T1', 'T1_C', 'sim', '1F');
  assert.equal(rSim.needsB1, false);
  assert.ok(rSim.walkM >= 20 && rSim.walkMin >= 1);
});
