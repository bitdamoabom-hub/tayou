import { test } from 'node:test';
import assert from 'node:assert/strict';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };
import { stationFace } from '../lib/stop-face.ts';
import { stationIds, type Graph } from '../lib/subway-graph.ts';
import { LINES } from '../lib/subway.ts';
import { MARKER, markerAnchor, markerStep, stopMarkerSvg } from '../lib/stop-marker.ts';

test('markerStep: headings snap to 15° steps so the map reuses a few images', () => {
  assert.equal(markerStep(null), null);
  assert.equal(markerStep(7), 0);
  assert.equal(markerStep(8), 15);
  assert.equal(markerStep(359), 0);
  assert.equal(markerStep(181), 180);
});

test('stopMarkerSvg: the arrow badge only when the heading is known, rotated by it', () => {
  assert.doesNotMatch(stopMarkerSvg(null), /rotate/);
  assert.match(stopMarkerSvg(90), /rotate\(90 /);
  assert.match(stopMarkerSvg(90), /^<svg /);
});

test('stopMarkerSvg: resolves all CSS vars for standalone SVG data URLs', () => {
  const svg = stopMarkerSvg(90);
  assert.doesNotMatch(svg, /var\(--/);
  assert.match(svg, /#2f63d9/);
  assert.match(svg, /#3ddcff/);
});

test('markerAnchor: the face stands to the right of the way buses go, so facing stops part', () => {
  const c = MARKER / 2;
  assert.deepEqual(markerAnchor(null), { x: c, y: c });
  assert.ok(markerAnchor(0).x < c);   // northbound: the face is east of the stop
  assert.ok(markerAnchor(180).x > c); // southbound: west of it
  assert.ok(markerAnchor(90).y < c);  // eastbound: south of it
});

test('stationFace: the lines a station has, as numbers or names in their colours', () => {
  const said = (ids?: string[]) => [...stationFace(ids).matchAll(/<text[^>]*>([^<]*)/g)].map(m => m[1]);
  assert.deepEqual(said(['1004', '1004']), ['4']); // both ways of one line
  assert.deepEqual(said(['1063']), ['경의', '중앙']); // two rows
  assert.deepEqual(said(['1077']), ['신분당']);
  assert.deepEqual(said(['1075', '1002']), ['2', '수']);
  assert.deepEqual(said(['JJ', '1004']), ['4']); // 진접선 is 4호선 carried on
  assert.deepEqual(said(['1001', '1004', '1063', '1065', '1032']), ['1', '4', 'G', '경', '공']); // 서울역
  assert.deepEqual(said(['1005', '1009', '1065', '1093', 'GG']), ['5', '9', '공', '서', '김']); // 김포공항
  for (const ids of [[], ['no such line'], undefined]) { // a train instead
    assert.deepEqual(said(ids), []);
    assert.match(stationFace(ids), /<path/);
  }
});

test('stationFace: no station loses a line', () => {
  const g = graphJson as unknown as Graph, most = { n: 0, at: '' };
  for (const name of new Set(Object.values(g.stations).map(s => s.name))) {
    const ids = [...new Set(stationIds(g, name).map(id => g.stations[id].line))].filter(id => id !== 'JJ'); // 4호선's own colour
    assert.equal(stationFace(ids).match(/<circle/g)!.length, Math.max(1, ids.length), `${name}: ${ids.map(id => LINES[id]?.name)}`);
    if (ids.length > most.n) Object.assign(most, { n: ids.length, at: name });
  }
  assert.equal(most.n, 5, most.at);
});
