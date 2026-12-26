import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CITY_CODES, cityTurn, clearText, fcstSummary, flowHint, incidentKind, accName, peopleText, parseAccTime, parseAccXml, parseCitydata, pickPlace,
  ridersHidden, roadSlow, tmToWgs, congestTone, atStreet, linkHeading, onWay, roadLine, type CityIncident,
} from '../lib/city.ts';
import { CITY_CRON, places, PLACES_CRON } from '../worker/src/city.ts';
import { tFor } from '../lib/i18n/index.ts';

const ko = tFor('ko');

const kst = (s: string) => Date.parse(`${s}+09:00`);

test('tmToWgs: AccInfo uses EPSG:5181 (영동대로 삼성역→코엑스 공사)', () => {
  const p = tmToWgs(205519.4194833633, 445688.9400387676);
  assert.ok(Math.abs(p.lat - 37.51066) < 0.0002, String(p.lat));
  assert.ok(Math.abs(p.lng - 127.06243) < 0.0002, String(p.lng));
});

test('parseAccTime: HHMM and HHMMSS, 000000, junk', () => {
  assert.equal(parseAccTime('20261125', '2100'), kst('2026-11-25T21:00:00'));
  assert.equal(parseAccTime('20261125', '194400'), kst('2026-11-25T19:44:00'));
  assert.equal(parseAccTime('20270301', '000000'), kst('2027-03-01T00:00:00'));
  assert.equal(parseAccTime('', '2100'), null);
  assert.equal(parseAccTime('20261125', '21'), null);
});

test('parseAccXml: the 11-25 20:19 feed, 14 rows in Seoul with tidy text', () => {
  const rows = parseAccXml(readFileSync('tests/fixtures/accinfo.xml', 'utf8'));
  assert.equal(rows.length, 14);
  const crash = rows.find(r => r.info.includes('남부순환로'))!;
  assert.equal(crash.type, 'A01');
  assert.equal(crash.link, '1210015400');
  assert.equal(crash.clearAt, kst('2026-11-25T21:00:00'));
  assert.equal(crash.startedAt, kst('2026-11-25T20:19:00'));
  const long = rows.find(r => r.info.includes('봉은교'))!;
  assert.ok(long.info.includes('\n'), 'CRs become line breaks');
  assert.ok(!long.info.includes('&#13;'));
  for (const r of rows) assert.ok(r.lat > 37.4 && r.lat < 37.7 && r.lng > 126.7 && r.lng < 127.2, r.info);
});

test('linkHeading: the way of the piece nearest the accident, whatever the order of the rows; no link → null', () => {
  const v = (n: number, x: number, y: number) => `<row><link_id>1</link_id><ver_seq>${n}</ver_seq><grs80tm_x>${x}</grs80tm_x><grs80tm_y>${y}</grs80tm_y></row>`;
  const east = v(2, 200200, 450000) + v(1, 200000, 450000) + v(3, 200200, 450300); // 200 m east, then 300 m north
  assert.equal(linkHeading(east, 200100, 450010), 90);
  assert.equal(linkHeading(east, 200190, 450200), 0);
  assert.equal(linkHeading(v(1, 200200, 450000) + v(2, 200000, 450000), 200100, 450010), 270); // the other side of the road
  assert.equal(linkHeading('<RESULT><CODE>INFO-200</CODE></RESULT>', 200100, 450010), null);
});

test('parseAccXml drops a broken row and keeps the rest', () => {
  const xml = '<AccInfo><row><acc_id>1</acc_id><acc_type>A01</acc_type><acc_info>x</acc_info><grs80tm_x>abc</grs80tm_x></row>'
    + '<row><acc_id>2</acc_id><acc_type>A01</acc_type><acc_info>사고</acc_info><grs80tm_x>205519.4</grs80tm_x><grs80tm_y>445688.9</grs80tm_y></row></AccInfo>';
  assert.deepEqual(parseAccXml(xml).map(r => r.id), ['2']);
});

test('incidentKind: 공사 only live when it clears within a day; 기타 on the map; 제보 skipped', () => {
  const now = kst('2026-11-25T20:30:00');
  assert.equal(incidentKind('A01', null, now), 'live');
  assert.equal(incidentKind('A10', null, now), 'live');
  assert.equal(incidentKind('A04', kst('2026-11-25T23:00:00'), now), 'live');
  assert.equal(incidentKind('A04', kst('2030-05-04T00:00:00'), now), 'long');
  assert.equal(incidentKind('A04', null, now), 'long');
  assert.equal(incidentKind('A11', null, now), 'map');
  assert.equal(incidentKind('A11', null, now, '강남 집회에 따른 버스 임시우회'), 'live');
  assert.equal(incidentKind('A11', null, now, '버스전용차로 안내'), 'map');
  assert.equal(incidentKind('A12', null, now), 'skip');
});

test('parseCitydata: 강남역 11-25 20:11', () => {
  const p = parseCitydata(JSON.parse(readFileSync('tests/fixtures/citydata-gangnam.json', 'utf8')))!;
  assert.equal(p.code, 'POI014');
  assert.equal(p.name, '강남역');
  assert.equal(p.congest, '약간 붐빔');
  assert.equal(p.ppltnMin, 68000);
  assert.equal(p.ppltnAt, kst('2026-11-25T19:40:00'));
  assert.equal(p.fcst.length, 12);
  assert.equal(p.fcst[0].lvl, '보통');
  assert.equal(p.roadIdx, '서행');
  assert.equal(p.roadSpd, 16);
  assert.equal(p.subOn10, 2250);
  assert.equal(p.subOff10, 925);
  assert.ok(p.busStops.includes('121000009'));
  assert.ok(p.subStations.includes('강남'));
  assert.equal(parseCitydata({ RESULT: { 'RESULT.CODE': 'ERROR-500' } }), null);
});

test('CITY_CODES: 121 places', () => {
  assert.equal(CITY_CODES.length, 121);
  assert.ok(CITY_CODES.includes('POI014') && !CITY_CODES.includes('POI022'));
});

test('cityTurn: five minutes in a row ask every place once, 25 a run at most', () => {
  const at = Date.parse('2026-12-25T07:03:00+09:00'), turns = [0, 1, 2, 3, 4].map(i => cityTurn(at + i * 60_000 + 200));
  assert.deepEqual(turns.flat().sort(), CITY_CODES);
  assert.ok(turns.every(t => t.length >= 24 && t.length <= 25)); // 50 calls a run is all Cloudflare's free plan gives: 73 of 121 places stood still for 8 days (2026-12-17~25)
  assert.deepEqual(cityTurn(at + 300_000), cityTurn(at));
});

test('city crons: places only at commute hours (07~09, 17~22 KST), and both are set in wrangler.toml as the code spells them', () => {
  const [min, hours, ...rest] = PLACES_CRON.split(' '); // Cloudflare reads crons in UTC
  const kst = hours.split(',').flatMap(p => { const [a, b = a] = p.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => (a + i + 9) % 24); });
  assert.deepEqual([min, ...rest], ['*', '*', '*', '*']);
  assert.deepEqual(kst.sort((a, b) => a - b), [7, 8, 17, 18, 19, 20, 21]);
  const toml = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
  for (const c of [CITY_CRON, PLACES_CRON]) assert.ok(toml.includes(`"${c}"`), c); // one the code doesn't know would run the bus alerts a second time
});

test('pickPlace: the narrowest place', () => {
  assert.equal(pickPlace([{ code: 'a', stopN: 55 }, { code: 'b', stopN: 18 }, { code: 'c', stopN: 40 }])!.code, 'b');
  assert.equal(pickPlace([]), null);
});

test('fcstSummary', () => {
  const f = (h: number, lvl: string) => ({ t: kst(`2026-11-25T${String(h).padStart(2, '0')}:00:00`), lvl, min: 0, max: 0 });
  assert.equal(fcstSummary('약간 붐빔', [f(21, '약간 붐빔'), f(22, '여유')], ko), '22시부터 여유로워져요');
  assert.equal(fcstSummary('약간 붐빔', [f(21, '보통')], ko), '21시부터 덜 붐벼요');
  assert.equal(fcstSummary('보통', [f(21, '붐빔')], ko), '21시에 더 붐벼요');
  assert.equal(fcstSummary('보통', [f(21, '보통')], ko), null);
  assert.equal(fcstSummary('??', [f(21, '보통')], ko), null);
});

test('flowHint and ridersHidden', () => {
  assert.equal(flowHint(2250, 925, ko), '타는 사람이 많은 때예요');
  assert.equal(flowHint(900, 2000, ko), '내리는 사람이 많은 때예요');
  assert.equal(flowHint(1000, 1200, ko), null);
  assert.equal(flowHint(null, 5, ko), null);
  assert.equal(ridersHidden(kst('2026-11-26T02:00:00')), true);
  assert.equal(ridersHidden(kst('2026-11-26T05:00:00')), false);
});

test('clearText, accName, peopleText, roadSlow, congestTone', () => {
  const now = kst('2026-11-25T20:30:00');
  assert.equal(clearText({ startedAt: null, clearAt: kst('2026-11-25T21:00:00') }, now), '21:00 해제 예정');
  assert.equal(clearText({ startedAt: null, clearAt: kst('2026-11-27T06:00:00') }, now), '11/27 해제 예정');
  assert.equal(clearText({ startedAt: kst('2026-11-25T19:59:00'), clearAt: null }, now), '19:59부터');
  assert.equal(clearText({ startedAt: null, clearAt: null }, now), null);
  assert.equal(accName('A01'), '교통사고');
  assert.equal(accName('Z99'), '돌발 상황');
  assert.equal(peopleText(68400, ko), '6만 8천');
  assert.equal(peopleText(69600, ko), '7만');
  assert.equal(peopleText(2200, ko), '2,200');
  assert.equal(peopleText(68400, tFor('en')), '68K');
  assert.equal(peopleText(69600, tFor('en')), '70K');
  assert.equal(roadSlow('서행'), true);
  assert.equal(roadSlow('원활'), false);
  assert.equal(congestTone('붐빔'), 'bad');
  assert.equal(congestTone('여유'), 'ok');
});

test('places: one that answers with no JSON or not at all costs only itself, and the log says so', async t => {
  const saved: string[] = [], said: string[] = [];
  t.mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')); });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const code = url.slice(-6);
    if (code === 'POI003') throw new Error('timeout');
    return new Response(code === 'POI002' ? '<html>error</html>' : JSON.stringify({ CITYDATA: { AREA_CD: code, AREA_NM: code } }));
  });
  const sql = Object.assign(async (q: TemplateStringsArray, ...v: unknown[]) => {
    if (q.join('').includes('insert into city_places')) saved.push(...(v[0] as { code: string }[]).map(r => r.code));
    return [{ calls: 1, n: 1 }];
  }, { json: (x: unknown) => x });
  await places(sql as never, 'k', ['POI001', 'POI002', 'POI003', 'POI004']);
  assert.deepEqual(saved, ['POI001', 'POI004']);
  assert.match(said.join(), /2 of 4 places/);
});

const acc = (type: string, o: Partial<CityIncident> = {}): CityIncident =>
  ({ id: type, type, dtype: null, info: '', lng: 127, lat: 37.5, startedAt: null, clearAt: null, dist: 200, kind: 'live', ...o });

test('atStreet: an accident on an expressway beside the stop is not the stop\'s, 남부순환로 is a street', () => {
  assert.equal(atStreet({ info: '경부고속도로 서울방향(서초IC→반포IC) 3차로 낙하물' }), false);
  assert.equal(atStreet({ info: '내부순환로 성산방향(정릉램프→국민대램프) 1차로 고장차량' }), false);
  assert.equal(atStreet({ info: '분당수서로 청담대교방향(청담대교남단→청담대교북단) 2차로 추돌사고' }), false);
  assert.equal(atStreet({ info: '[기타] 강변북로 구리 방향 통제' }), false);
  assert.equal(atStreet({ info: '남부순환로 (사당역 → 경부고속도로 입구) 사고' }), true);
  assert.equal(atStreet({ info: '신반포로 (고속터미널 → 논현역) 사고' }), true);
});

test('roadLine: one with its end, several by kind (accidents first), five = the API\'s most → 여러 건', () => {
  const now = kst('2026-12-26T16:00:00');
  assert.equal(roadLine([], now), null);
  assert.deepEqual(roadLine([acc('A01', { clearAt: kst('2026-12-26T17:30:00') })], now), { what: '근처 교통사고', when: '17:30 해제 예정' });
  assert.deepEqual(roadLine([acc('A10'), acc('A10'), acc('A10')], now), { what: '근처 집회·행사 3건', when: '늦을 수 있어요' });
  assert.equal(roadLine([acc('A10'), acc('A10'), acc('A01')], now)!.what, '근처 교통사고, 집회·행사 3건');
  assert.equal(roadLine(Array(5).fill(acc('A10')), now)!.what, '근처 집회·행사 여러 건');
  assert.equal(roadLine([acc('A11')], now)!.what, '근처 버스 우회');
});

test('onWay: only for a bus that has yet to pass it', () => {
  assert.equal(onWay({ type: 'A01', back: 3 }, 4), '오는 길 사고');
  assert.equal(onWay({ type: 'A08', back: 0 }, 1), '오는 길 화재');
  assert.equal(onWay({ type: 'A02', back: 0 }, 1), '오는 길 고장차');
  assert.equal(onWay({ type: 'A01', back: 3 }, 3), null);
  assert.equal(onWay({ type: 'A01', back: 3 }, null), null);
  assert.equal(onWay(undefined, 4), null);
});
