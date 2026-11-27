// 길찾기 2단계: 버스 + 지하철 메모리 노선망 (lib/transit-graph.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNet, headwaySec, nearStops, subwaySequences, type TransitFile } from '../lib/transit-graph.ts';
import { withExpress } from '../lib/subway-express.ts';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };
import segmentsJson from '../lib/subway-segments.json' with { type: 'json' };
import expressJson from '../lib/subway-express.json' with { type: 'json' };
import type { Graph } from '../lib/subway-graph.ts';
import type { Times } from '../lib/subway-segments.ts';

const g = withExpress(graphJson as unknown as Graph, expressJson);
const times = segmentsJson as Times;
const seqs = subwaySequences(g, times);
const names = (ids: string[]) => ids.map(id => g.stations[id].name);
const has = (s: { ids: string[] }, a: string, b: string) => names(s.ids).some((n, i, all) => n === a && all[i + 1] === b);

test('subwaySequences: branches give one sequence each', () => {
  const l1 = seqs.filter(s => s.line === '1001' && s.updn === '하행');
  assert.ok(l1.some(s => has(s, '구로', '구일')), 'Incheon branch');
  assert.ok(l1.some(s => has(s, '구로', '가산디지털단지')), 'Cheonan branch');
  const l2 = seqs.filter(s => s.line === '1002');
  // 성수·신정 branch trains run to the junction only: no one-seat ride from the branch onto the ring
  assert.ok(l2.some(s => names(s.ids).includes('신설동') && names(s.ids).includes('성수') && !names(s.ids).includes('시청')));
  assert.ok(l2.some(s => names(s.ids).includes('까치산') && names(s.ids).includes('신도림') && !names(s.ids).includes('시청')));
  assert.ok(!l2.some(s => names(s.ids).includes('신설동') && names(s.ids).includes('시청')));
});

test('subwaySequences: ring line wraps', () => {
  const ring = seqs.filter(s => s.line === '1002' && s.updn === '내선' && names(s.ids).includes('시청'));
  assert.equal(ring.length, 1);
  assert.ok(ring[0].ids.length > 43, `length ${ring[0].ids.length}`);
  const n = names(ring[0].ids), i = n.indexOf('시청');
  assert.equal(n[i + 1], '을지로입구');
  const d = ring[0].cum[i + 1] - ring[0].cum[i];
  assert.ok(d >= 60 && d <= 300, `시청→을지로입구 ${d}s`);
  assert.ok(ring[0].cum.every((c, k) => k === 0 || c > ring[0].cum[k - 1]), 'times keep adding up');
});

const file: TransitFile = {
  built: '2026-11-27',
  stops: [['100', 12697700, 3756600, 2], ['101', 12698000, 3756600, 2], ['102', 12700000, 3756600, 3]],
  routes: [['9001', '101', '3', 1, 8, '0430', '2300', [0, 1, 2], [0, 60, 200]]],
  subway: { 시청: [12697700, 3756570], 종각: [12698300, 3757020] },
};

test('buildNet: subway stops get station coordinates; same-name platforms are separate stops', () => {
  const net = buildNet(file, g, times);
  const city = net.stops.filter(s => s.sub?.name === '시청');
  assert.deepEqual(city.map(s => s.sub!.line).sort(), ['1001', '1002']);
  assert.ok(city.every(s => s.lng === 126.977 && s.lat === 37.5657));
  const bus = net.routes.find(r => r.kind === 'bus')!;
  assert.deepEqual([bus.name, bus.headway, bus.first, bus.last], ['101', 480, 270, 1380]);
  assert.deepEqual(bus.stops.map(i => net.stops[i].bus!.id), ['100', '101', '102']);
  assert.ok(net.at[bus.stops[1]].includes(net.routes.indexOf(bus)));
  assert.ok(net.routes.some(r => r.kind === 'subway' && r.stops.some(i => net.stops[i].sub?.name === '시청')));
  assert.ok(net.routes.filter(r => r.kind === 'subway').every(r => r.stops.every(i => net.stops[i].sub)), 'stations without coordinates are left out');
});

test('nearStops: within the radius, nearest first, by kind', () => {
  const net = buildNet(file, g, times);
  const p = { lng: 126.977, lat: 37.566 };
  const bus = nearStops(net, p, 500, 'bus');
  assert.deepEqual(bus.map(x => net.stops[x.stop].bus!.id), ['100', '101']); // 0 m, ~265 m; '102' is ~2 km away
  assert.ok(bus[0].d < bus[1].d);
  assert.ok(nearStops(net, p, 500, 'subway').every(x => net.stops[x.stop].sub));
  assert.ok(nearStops(net, p, 500, 'subway').some(x => net.stops[x.stop].sub!.name === '시청'));
});

test('headwaySec: route headway, else defaults by type and line', () => {
  assert.equal(headwaySec({ kind: 'bus', tp: '3', id: '1' }, 8), 480);
  assert.equal(headwaySec({ kind: 'bus', tp: '2', id: '1' }, null), 600);
  assert.equal(headwaySec({ kind: 'bus', tp: '직행좌석버스', id: '1' }, null), 900);
  assert.equal(headwaySec({ kind: 'subway', tp: null, id: '1002' }, null), 360);
  assert.equal(headwaySec({ kind: 'subway', tp: null, id: '1067' }, null), 1200);
  assert.equal(headwaySec({ kind: 'subway', tp: null, id: '9999' }, null), 600);
});
