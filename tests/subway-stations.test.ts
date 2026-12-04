import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchKey, buildStations, fixMaster, NO_REALTIME, API_NAME_SEP, buildLineCodes } from '../lib/subway-stations.ts';

test('NO_REALTIME lines', () => {
  assert.deepEqual(NO_REALTIME, ['인천1호선', '인천2호선', '에버라인선', '의정부선', '김포골드라인', '진접선', '대전1호선']);
});

test('matchKey: trailing parentheses, dots, spaces, 서울역', () => {
  assert.equal(matchKey('천호(풍납토성)'), '천호');
  assert.equal(matchKey('4.19 민주묘지'), matchKey('4·19민주묘지'));
  assert.equal(matchKey('서울역'), '서울');
});

test('buildStations: groups transfer stations, averages coords, lines collected', () => {
  const { rows } = buildStations([
    { BLDN_NM: '강남', ROUTE: '2호선', LAT: '37.4980', LOT: '127.0270' },
    { BLDN_NM: '강남', ROUTE: '신분당선', LAT: '37.4960', LOT: '127.0290' },
  ], ['강남'], {});
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].lines, ['2호선', '신분당선']);
  assert.ok(Math.abs(rows[0].lat - 37.497) < 1e-9 && Math.abs(rows[0].lng - 127.028) < 1e-9);
});

test('buildStations: apiName from realtime names, aliases, unmatched reported', () => {
  const m = (n: string, r = '3호선') => ({ BLDN_NM: n, ROUTE: r, LAT: '37.5', LOT: '127' });
  const { rows, unmatched } = buildStations([m('서울역', '1호선'), m('응암', '6호선'), m('천호(풍납토성)', '5호선')],
    ['서울', '응암순환(상선)', '천호', '시우'], { '응암순환(상선)': '응암' });
  const api = Object.fromEntries(rows.map(r => [r.name, r.apiName]));
  assert.deepEqual(api, { '서울역': '서울', '응암': '응암순환(상선)', '천호(풍납토성)': '천호' });
  assert.deepEqual(unmatched, ['시우']);
});

test('buildStations: realtime false only when every line is a no-realtime line', () => {
  const { rows } = buildStations([
    { BLDN_NM: '부평', ROUTE: '경인선', LAT: '37.49', LOT: '126.72' }, { BLDN_NM: '부평', ROUTE: '인천1호선', LAT: '37.49', LOT: '126.72' },
    { BLDN_NM: '예술회관', ROUTE: '인천1호선', LAT: '37.45', LOT: '126.70' },
  ], [], {});
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.realtime])), { 부평: true, 예술회관: false });
});

test('buildStations: each realtime name goes to one station — alias, else the exact name, else the shortest same-key name', () => {
  const m = (n: string, r: string) => ({ BLDN_NM: n, ROUTE: r, LAT: '37.5', LOT: '127' });
  // live API, 2026-11-15: "서울" = 1·4·경의중앙·공항, "서울역" = GTX-A; 올림픽공원 splits 9호선 / 5호선; 신도림지선 = 2호선 branch
  const { rows, unmatched } = buildStations(
    [m('서울역', '1호선'), m('서울역', '수도권 광역급행철도'), m('신촌', '2호선'), m('신촌(경의중앙선)', '경의중앙선'),
     m('올림픽공원(한국체대)', '5호선'), m('올림픽공원(한국체대)', '9호선'), m('신도림', '2호선')],
    ['서울', '서울역', '신촌', '신촌(경의중앙선)', '올림픽공원', '올림픽공원(한국체대)', '신도림', '신도림지선'],
    { '신도림지선': '신도림' });
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.apiName])), {
    '서울역': '서울|서울역', '신촌': '신촌', '신촌(경의중앙선)': '신촌(경의중앙선)',
    '올림픽공원(한국체대)': '올림픽공원|올림픽공원(한국체대)', '신도림': '신도림|신도림지선',
  });
  assert.deepEqual(unmatched, []);
  // a live name can hold a comma itself
  assert.equal(buildStations([m('남한산성입구(성남법원.검찰청)', '8호선')], ['남한산성입구(성남법원,검찰청)'], {}).rows[0].apiName.split(API_NAME_SEP).length, 1);
});

test('fixMaster: GTX-A 서울 joins 서울역; the 경의중앙선 신촌 is its own station', () => {
  const r = (BLDN_NM: string, ROUTE: string) => ({ BLDN_NM, ROUTE, LAT: '37.5', LOT: '127' });
  assert.equal(fixMaster(r('서울', '수도권 광역급행철도')).BLDN_NM, '서울역');
  assert.equal(fixMaster(r('신촌', '경의중앙선')).BLDN_NM, '신촌(경의중앙선)');
  assert.equal(fixMaster(r('신촌', '2호선')).BLDN_NM, '신촌');
  assert.equal(fixMaster(r('강남', '2호선')).BLDN_NM, '강남');
});

test('buildLineCodes: timetable codes go to stations by matchKey; overrides split same-name stations', () => {
  const r = (STATION_CD: string, STATION_NM: string, LINE_NUM: string) => ({ STATION_CD, STATION_NM, LINE_NUM });
  // SearchSTNBySubwayLineInfo, 2026-11-15
  const { rows, unmatched } = buildLineCodes(
    [r('0222', '강남', '02호선'), r('4307', '강남', '신분당선'), r('0426', '서울역', '04호선'), r('9005', '서울', 'GTX-A'),
     r('0240', '신촌', '02호선'), r('1252', '신촌', '경의선'), r('9999', '없는역', '01호선')],
    ['강남', '서울역', '신촌', '신촌(경의중앙선)'], { '신촌|경의선': '신촌(경의중앙선)' });
  assert.deepEqual(rows, [
    { name: '강남', line: '02호선', stationCd: '0222' }, { name: '강남', line: '신분당선', stationCd: '4307' },
    { name: '서울역', line: '04호선', stationCd: '0426' }, { name: '서울역', line: 'GTX-A', stationCd: '9005' },
    { name: '신촌', line: '02호선', stationCd: '0240' }, { name: '신촌(경의중앙선)', line: '경의선', stationCd: '1252' },
  ]);
  assert.deepEqual(unmatched, ['없는역 01호선']);
});
