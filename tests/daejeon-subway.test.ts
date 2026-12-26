import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DJ1_GRAPH, DJ1_RUN, DJ1_STATIONS } from '../lib/daejeon-subway.ts';
import graphJson from '../lib/subway-graph.json' with { type: 'json' };
import segments from '../lib/subway-segments.json' with { type: 'json' };
import { stationIds, type Graph } from '../lib/subway-graph.ts';
import { subwaySequences } from '../lib/transit-graph.ts';
import { matchKey } from '../lib/subway-stations.ts';
import { lineIdsAt, parseTagoTt, TT_LINES, ttLineOfMaster, ttStationId, updnOf } from '../lib/subway-tago.ts';
import { lineIdOf, LINES, stationTitle } from '../lib/subway.ts';
import { noticeTargets, type Notice } from '../lib/subway-notice.ts';

test('대전 1호선: 22 stations, 판암 to 반석, with TAGO ids in that order', () => {
  assert.equal(DJ1_STATIONS.length, 22);
  assert.deepEqual([DJ1_STATIONS[0].name, DJ1_STATIONS[21].name], ['판암', '반석']);
  assert.equal(ttStationId('D1', '대전역'), 'MTRDJ10004');
  assert.deepEqual(DJ1_STATIONS.map(s => ttStationId('D1', s.name)), DJ1_STATIONS.map((_, i) => `MTRDJ1${String(i + 1).padStart(4, '0')}`));
  assert.equal(updnOf('MTRDJ10004', 'MTRDJ10001'), '상행'); // toward 판암
  assert.deepEqual(TT_LINES.D1.heads, { 상행: '판암', 하행: '반석' });
});

test('a name Seoul also has is stored with (대전) and never meets the Seoul station', () => {
  for (const n of ['신흥', '용문', '시청', '월드컵경기장']) {
    assert.ok(DJ1_STATIONS.some(s => s.name === `${n}(대전)`), n);
    assert.notEqual(matchKey(`${n}(대전)`), matchKey(n));
  }
  const g = graphJson as unknown as Graph;
  assert.ok(stationIds(g, '시청').every(id => g.stations[id].line !== 'D1'));
  // the keys of toilets, lockers and exits: no Daejeon station shares one with another line's station
  const others = new Set(Object.values(g.stations).filter(s => s.line !== 'D1').map(s => matchKey(s.name)));
  assert.deepEqual(DJ1_STATIONS.filter(s => others.has(matchKey(s.name))), []);
  assert.equal(matchKey('천호(풍납토성)'), '천호'); // as before
  assert.equal(stationTitle('시청(대전)'), '시청역(대전)');
});

test('the line is in the checked-in graph, both ways, about 40 minutes end to end', () => {
  const g = graphJson as unknown as Graph;
  for (const [id, s] of Object.entries(DJ1_GRAPH.stations)) assert.deepEqual(g.stations[id], s);
  for (const [k, sec] of Object.entries(DJ1_RUN)) assert.equal((segments.run as Record<string, number>)[k], sec);
  const seqs = subwaySequences(g, segments).filter(s => s.line === 'D1');
  assert.deepEqual(seqs.map(s => `${s.updn} ${s.ids.length}`).sort(), ['상행 22', '하행 22']);
  for (const s of seqs) assert.ok(Math.abs(s.cum.at(-1)! - 40 * 60) <= 90, String(s.cum.at(-1)));
  assert.equal(g.stations[seqs.find(s => s.updn === '하행')!.ids[0]].name, '판암');
});

test("its line name is not Seoul's 1호선: no Seoul delay notice for a Daejeon rider", () => {
  assert.equal(ttLineOfMaster('대전1호선'), 'D1');
  assert.equal(lineIdOf('대전1호선'), null);
  const now = Date.parse('2026-12-04T09:00:00+09:00');
  const n: Notice = { id: 'x', lines: ['1호선'], stnCodes: [], updn: '', title: '1호선 지연', body: '', kind: '5', nonstop: false, startsAt: now - 60_000, endsAt: null };
  const user = (lines: string[]) => [{ userId: 1, lines, todayCount: 0, sent: [] }];
  assert.equal(noticeTargets([n], user(['1호선']), now).length, 1);
  assert.equal(noticeTargets([n], user(['대전1호선', LINES.D1.name]), now).length, 0);
});

test('a terminal is shown without its subtitle: 판암(대전대) → 판암', () => {
  const item = { subwayStationId: 'MTRDJ10004', arrTime: '053600', depTime: '053600', endSubwayStationId: 'MTRDJ10001', endSubwayStationNm: '판암(대전대)' };
  assert.equal(parseTagoTt({ response: { header: { resultCode: '00' }, body: { items: { item } } } })?.[0].dest, '판암');
});

test('lineIdsAt: timetable lines join the graph\'s; the other names only where nothing else is known', () => {
  assert.deepEqual(lineIdsAt(['1005', '1009', '1065', '1093'], ['서해선', '5호선', '9호선', '공항철도1호선', '김포골드라인']), ['1005', '1009', '1065', '1093', 'GG']);
  assert.deepEqual(lineIdsAt([], ['인천1호선', '인천2호선']), ['I1', 'I2']);
  assert.deepEqual([lineIdsAt([], ['경부선']), lineIdsAt([], ['경의중앙선'])], [['1001'], ['1063']]); // 광명·서동탄, 임진강·운천
  assert.deepEqual(lineIdsAt(['1002'], ['수도권 광역급행철도']), ['1002']); // 삼성: its GTX-A has not opened
});
