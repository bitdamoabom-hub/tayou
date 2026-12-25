import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubwayResponse, secondsLeft, statusNow, subwayArrivalUrl, fetchSubwayArrivals, mergeLines, stationTitle, lineInk, LINES, SUBWAY_PER_STOP_SEC, STALE_SEC, type SubwayTrain } from '../lib/subway.ts';

// One row of realtimeStationArrival as the API sends it (only the fields we read).
const row = (over: Record<string, string> = {}) => ({
  subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 역삼방면', statnNm: '강남', btrainSttus: '일반', barvlDt: '0',
  btrainNo: '2201', bstatnNm: '성수', recptnDt: '2026-11-15 08:00:00', arvlMsg2: '[3]번째 전역 (서초)', arvlMsg3: '서초',
  arvlCd: '99', lstcarAt: '0', ordkey: '01003성수0', ...over,
});
const ok = (rows: unknown[]) => ({ errorMessage: { status: 200, code: 'INFO-000' }, realtimeArrivalList: rows });

test('constants: 120 s per stop, stale after 10 min, line names and colors', () => {
  assert.equal(SUBWAY_PER_STOP_SEC, 120);
  assert.equal(STALE_SEC, 600);
  assert.deepEqual(LINES['1002'], { name: '2호선', color: '#00A84D', tt: '02호선' });
  assert.deepEqual(LINES['1077'], { name: '신분당', color: '#D4003B', tt: '신분당선' });
});

test('parseSubwayResponse: groups by line then updnLine, heading from trainLineNm, 2 trains by ordkey', () => {
  const lines = parseSubwayResponse(ok([
    row({ ordkey: '01002성수0', btrainNo: 'A' }),
    row({ ordkey: '01001성수0', btrainNo: 'B' }),
    row({ ordkey: '01003성수0', btrainNo: 'C' }),
    row({ subwayId: '1077', updnLine: '하행', trainLineNm: '광교행 - 양재방면' }),
  ]))!;
  assert.deepEqual(lines.map(l => l.id), ['1002', '1077']);
  assert.equal(lines[0].name, '2호선');
  assert.equal(lines[0].directions[0].heading, '역삼');
  assert.equal(lines[0].directions[0].updn, '내선');
  assert.deepEqual(lines[0].directions[0].trains.map(t => t.no), ['B', 'A']);
  assert.equal(lines[1].directions[0].heading, '양재');
  // live 9호선 at 올림픽공원: the express marker trails 방면 (the train's own badge says 급행)
  const nine = parseSubwayResponse(ok([row({ subwayId: '1009', updnLine: '상행', trainLineNm: '중앙보훈병원행 - 한성백제방면 (급행)' })]))!;
  assert.equal(nine[0].directions[0].heading, '한성백제');
});

test('parseSubwayResponse: a row received 4+ min before the station\'s newest row is a left-over (ghost) train and is dropped', () => {
  // live 금정 2026-11-16 21:4x: an express "진입" row 15 min old next to fresh rows, same direction
  const lines = parseSubwayResponse(ok([
    row({ subwayId: '1004', updnLine: '하행', btrainNo: 'ghost', arvlCd: '0', ordkey: '00000오이도1', recptnDt: '2026-11-16 21:27:00' }),
    row({ subwayId: '1004', updnLine: '하행', btrainNo: 'next', ordkey: '01002오이도0', recptnDt: '2026-11-16 21:41:30' }),
    row({ subwayId: '1004', updnLine: '상행', btrainNo: 'lag', ordkey: '01003당고개0', recptnDt: '2026-11-16 21:38:50' }), // 160 s behind: Korail lag, kept
    row({ subwayId: '1001', updnLine: '상행', btrainNo: 'ghost2', arvlCd: '1', recptnDt: '2026-11-16 21:22:00' }), // only row of its direction
  ]))!;
  const dir = (id: string, updn: string) => lines.find(l => l.id === id)!.directions.find(d => d.updn === updn)!;
  assert.deepEqual(dir('1004', '하행').trains.map(t => t.no), ['next']);
  assert.deepEqual(dir('1004', '상행').trains.map(t => t.no), ['lag']);
  assert.deepEqual(dir('1001', '상행').trains, []); // the card stays, with no trains
});

test('parseSubwayResponse with gone: a train seen 출발 does not come back as 도착 for 5 min (live 서울역 2026-11-17 09:10)', () => {
  const gone = new Map<string, number>();
  const t0 = Date.parse('2026-11-17T09:10:00+09:00');
  const up = { subwayId: '1001', updnLine: '상행', statnNm: '서울', recptnDt: '2026-11-17 09:09:00' };
  parseSubwayResponse(ok([row({ ...up, btrainNo: '0428', arvlCd: '2' })]), gone, t0);
  const later = ok([row({ ...up, btrainNo: '0428', arvlCd: '1', ordkey: '01000광운대0' }), row({ ...up, btrainNo: '0614', arvlCd: '5', ordkey: '01001청량리0' })]);
  assert.deepEqual(parseSubwayResponse(later, gone, t0 + 60_000)![0].directions[0].trains.map(t => t.no), ['0614']);
  assert.deepEqual(parseSubwayResponse(later, gone, t0 + 301_000)![0].directions[0].trains.map(t => t.no), ['0428', '0614']); // forgotten after 5 min
  assert.deepEqual(parseSubwayResponse(later)![0].directions[0].trains.map(t => t.no), ['0428', '0614']); // no memory (Worker): as before
});

test('parseSubwayResponse: the same train listed twice in a direction keeps only its newest row (live 서울역 #1603)', () => {
  const dn = { subwayId: '1001', updnLine: '하행', statnNm: '서울', btrainNo: '1603', bstatnNm: '인천' };
  const lines = parseSubwayResponse(ok([
    row({ ...dn, btrainSttus: '일반', arvlCd: '5', recptnDt: '2026-11-17 09:19:07', ordkey: '11001인천0' }),
    row({ ...dn, btrainSttus: '급행', arvlCd: '3', recptnDt: '2026-11-17 09:21:50', ordkey: '11001인천1' }),
    row({ ...dn, btrainNo: '0061', arvlCd: '99', recptnDt: '2026-11-17 09:21:50', ordkey: '12003인천0' }),
  ]))!;
  assert.deepEqual(lines[0].directions[0].trains.map(t => [t.no, t.kind]), [['1603', '급행'], ['0061', '일반']]);
});

test('parseSubwayResponse: the words win over the code: 8호선 sends 1 (도착) for every train, 9호선 at 김포공항 for one still at 개화 (live 2026-12-25)', () => {
  const say = (arvlMsg2: string, arvlMsg3: string, over = {}) => {
    const t = parseSubwayResponse(ok([row({ subwayId: '1008', statnNm: '잠실', arvlCd: '1', arvlMsg2, arvlMsg3, ...over })]))![0].directions[0].trains[0];
    return [t.arriving, t.stops, t.status];
  };
  assert.deepEqual(say('[4]번째 전역 (문정)', '문정'), [false, 4, '4정거장 전 · 문정']);
  assert.deepEqual([say('전역 진입', '석촌'), say('전역 도착', '석촌'), say('전역 출발', '석촌')], [[false, 1, '전역 진입'], [false, 1, '전역 도착'], [false, 1, '전역 출발']]);
  assert.deepEqual(say('잠실 도착', '잠실'), [true, 0, '도착']);
  assert.deepEqual(say('개화 도착', '개화', { subwayId: '1009', statnNm: '김포공항' }), [false, null, '지금 개화']);
  assert.deepEqual(say('신도림 도착', '개봉', { subwayId: '1001', statnNm: '신도림' }), [true, 0, '도착']); // arvlMsg3 may lag
  const left = [row({ subwayId: '1008', statnNm: '다산', arvlCd: '1', arvlMsg2: '다산 출발', arvlMsg3: '다산' })]; // live 2026-12-26: the same train had left the next two stops too
  assert.deepEqual(parseSubwayResponse(ok(left)), []);
});

test('parseSubwayResponse: INFO-200 is no trains, other codes and junk are failures', () => {
  assert.deepEqual(parseSubwayResponse({ errorMessage: { status: 200, code: 'INFO-200' } }), []);
  // live shape at 광명 (shuttle, few trains a day): top-level, status 500
  assert.deepEqual(parseSubwayResponse({ status: 500, code: 'INFO-200', message: '해당하는 데이터가 없습니다.', total: 0 }), []);
  assert.equal(parseSubwayResponse({ status: 500, code: 'ERROR-337', message: '한도 초과' }), null);
  assert.equal(parseSubwayResponse('oops'), null);
  assert.equal(parseSubwayResponse(null), null);
});

test('row fields: express, last train, stops from [N], arriving codes, departed dropped', () => {
  const t = (o: Record<string, string>) => parseSubwayResponse(ok([row(o)]))![0]?.directions[0].trains[0];
  assert.equal(t({ btrainSttus: '급행' }).kind, '급행');
  assert.equal(t({ lstcarAt: '1' }).last, true);
  assert.equal(t({ arvlCd: '99', arvlMsg2: '[5]번째 전역 (선릉)' }).stops, 5);
  assert.equal(t({ arvlCd: '3' }).stops, 1);
  assert.equal(t({ arvlCd: '0' }).arriving, true);
  assert.equal(t({ subwayId: '1005', barvlDt: '240' }).rawSec, 240); // as sent (2호선 gets +60, see API_SEC_OFFSET)
  assert.equal(t({}).rawSec, null);
  assert.equal(t({}).dest, '성수');
  assert.equal(t({ arvlMsg2: '[5]번째 전역 (선릉)' }).status, '5정거장 전 · 선릉'); // not the API's raw text
  assert.equal(t({ arvlMsg2: '[7]번째 전역 (총신대입구(이수))' }).status, '7정거장 전 · 총신대입구(이수)'); // a name with its own parentheses (live 2026-11-18)
  assert.equal(t({ arvlMsg2: '11분 20초 후', arvlMsg3: '사당', barvlDt: '680' }).status, '지금 사당'); // time is shown already
  assert.equal(parseSubwayResponse(ok([row({ arvlCd: '2' })]))!.length, 0);
});

test('secondsLeft: barvlDt minus time since recptnDt (KST); stops x120 estimated; stale after 10 min', () => {
  const at = Date.parse('2026-11-15T08:00:00+09:00');
  const tr = (o: Partial<SubwayTrain>): SubwayTrain => ({ no: '1', dest: '', kind: '일반', last: false, rawSec: null, stops: null, arriving: false, status: '', now: '', at, ...o });
  assert.deepEqual(secondsLeft(tr({ rawSec: 300 }), at + 60_000), { sec: 240, estimated: false, stale: false });
  assert.deepEqual(secondsLeft(tr({ rawSec: 30 }), at + 60_000), { sec: 0, estimated: false, stale: false });
  assert.deepEqual(secondsLeft(tr({ stops: 3 }), at), { sec: 360, estimated: true, stale: false });
  assert.deepEqual(secondsLeft(tr({ arriving: true }), at), { sec: 0, estimated: false, stale: false });
  assert.deepEqual(secondsLeft(tr({}), at), { sec: null, estimated: false, stale: false });
  assert.equal(secondsLeft(tr({ rawSec: 300 }), at + 601_000).stale, true);
});

test('parse: recptnDt "2026-11-15 08:00:00" is read as KST', () => {
  assert.equal(parseSubwayResponse(ok([row({ recptnDt: '2026-11-15 08:00:00' })]))![0].directions[0].trains[0].at, Date.parse('2026-11-15T08:00:00+09:00'));
});

test('subwayArrivalUrl: station names with dots, middle dots, parentheses survive', () => {
  for (const n of ['4·19민주묘지', '천호(풍납토성)', '응암순환(상선)'])
    assert.ok(subwayArrivalUrl(n, 'K').endsWith('/realtimeStationArrival/0/40/' + encodeURIComponent(n)));
});

test('fetchSubwayArrivals: parsed lines on success, null on network error or non-JSON', async () => {
  const res = (body: string) => async () => new Response(body);
  assert.equal((await fetchSubwayArrivals('강남', 'K', res(JSON.stringify(ok([row()])))))!.length, 1);
  assert.equal(await fetchSubwayArrivals('강남', 'K', res('<html>')), null);
  assert.equal(await fetchSubwayArrivals('강남', 'K', async () => { throw new Error('down'); }), null);
});

test('mergeLines: one station asked under several names', () => {
  const dir = (heading: string) => ({ updn: '상행', heading, trains: [] });
  const line = (id: string, ...h: string[]) => ({ id, name: id, color: '#000', directions: h.map(dir) });
  assert.equal(mergeLines([null, null]), null);
  assert.deepEqual(mergeLines([[line('1002', '성수')], null, [line('1002', '까치산'), line('1005', '방화')]]),
    [line('1002', '성수', '까치산'), line('1005', '방화')]);
});

test('stationTitle: 역 goes before the parentheses and is never doubled', () => {
  assert.equal(stationTitle('강남'), '강남역');
  assert.equal(stationTitle('올림픽공원(한국체대)'), '올림픽공원역(한국체대)');
  assert.equal(stationTitle('신촌(경의중앙선)'), '신촌역(경의중앙선)');
  assert.equal(stationTitle('서울역'), '서울역');
});

import { trackPos, TRACK_STOPS } from '../lib/subway.ts';

test('train(): now = the station the train is at (arvlMsg3), empty when missing', () => {
  const t = (over: Record<string, string>) => parseSubwayResponse(ok([row(over)]))![0].directions[0].trains[0];
  assert.equal(t({}).now, '서초');
  assert.equal(t({ arvlMsg3: '' }).now, '');
});

test('trackPos: 0 at my station, eases between stops by time, never ahead of the stop count, capped at the left end', () => {
  const at = Date.parse('2026-11-15T08:00:00+09:00');
  const tr = (o: Partial<SubwayTrain>): SubwayTrain => ({ no: '1', dest: '', kind: '일반', last: false, rawSec: null, stops: null, arriving: false, status: '', now: '', at, ...o });
  assert.equal(trackPos(tr({ arriving: true, stops: 0 }), at), 0);
  assert.equal(trackPos(tr({ stops: 2, rawSec: 240 }), at), 2);
  assert.equal(trackPos(tr({ stops: 2, rawSec: 240 }), at + 60_000), 1.5);
  assert.equal(trackPos(tr({ stops: 2, rawSec: 240 }), at + 200_000), 1); // stops − 1 at most
  assert.equal(trackPos(tr({ stops: 2, rawSec: 600 }), at), 2); // a slow estimate doesn't pull it back
  assert.equal(trackPos(tr({ stops: 9 }), at), TRACK_STOPS);
  assert.equal(trackPos(tr({ rawSec: 300 }), at), 2.5); // time only
  assert.equal(trackPos(tr({ stops: 2, rawSec: 240 }), at + (STALE_SEC + 1) * 1000), null);
  assert.equal(trackPos(tr({}), at), null);
});

test('parseSubwayResponse: just after midnight 8호선 stamps last night\'s rows with the new date: they are a day off, not fresh (live 암사 2026-12-26 00:09:58)', () => {
  const now = Date.parse('2026-12-26T00:09:58+09:00');
  const old = row({ subwayId: '1008', updnLine: '상행', btrainNo: '8240', arvlCd: '1', arvlMsg2: '암사 도착', arvlMsg3: '암사', barvlDt: '0', recptnDt: '2026-12-26 23:57:49' });
  const [alone] = parseSubwayResponse(ok([old]), undefined, now)!;
  assert.equal(alone.directions[0].trains[0].at, Date.parse('2026-12-25T23:57:49+09:00'));
  const next = row({ subwayId: '1008', updnLine: '상행', btrainNo: '8244', arvlCd: '99', arvlMsg2: '[3]번째 전역 (천호)', recptnDt: '2026-12-26 00:09:40' });
  assert.deepEqual(parseSubwayResponse(ok([old, next]), undefined, now)![0].directions[0].trains.map(t => t.no), ['8244']); // 12 min older than the newest row: a ghost
});

test('parseSubwayResponse: a line whose clock runs ahead does not wipe the other lines (live 강남 2026-11-18 12:53, 신분당 +5 min)', () => {
  const now = Date.parse('2026-11-18T12:53:53+09:00');
  const lines = parseSubwayResponse(ok([
    row({ btrainNo: '2225', barvlDt: '260', recptnDt: '2026-11-18 12:53:13' }),
    row({ subwayId: '1077', updnLine: '상행', trainLineNm: '신사행 - 신논현방면', btrainNo: '23', arvlCd: '5', recptnDt: '2026-11-18 12:58:35' }),
  ]), undefined, now)!;
  assert.deepEqual(lines.find(l => l.id === '1002')!.directions[0].trains.map(t => t.no), ['2225']);
  const sb = lines.find(l => l.id === '1077')!.directions[0].trains[0];
  assert.equal(sb.at, now); // a time in the future counts as now, so its countdown runs
  assert.equal(secondsLeft(sb, now + 60_000).stale, false);
});

test('secondsLeft: without rawSec, sched (timetable) beats stops × 120, counted from at', () => {
  const t: SubwayTrain = { no: '1', dest: '불암산', kind: '일반', last: false, rawSec: null, stops: 4, arriving: false, status: '', now: '금정', at: 0, sched: 400 };
  assert.deepEqual(secondsLeft(t, 100_000), { sec: 300, estimated: true, stale: false });
  assert.deepEqual(secondsLeft({ ...t, sched: null }, 100_000), { sec: 480, estimated: true, stale: false });
});

test('2호선 API seconds run short: +60 s (measured 2026-11-18 afternoon and evening, 4 stations: 1분 안 29~38% → 64~70%)', () => {
  const one = (o: Record<string, string>) => parseSubwayResponse({ errorMessage: { code: 'INFO-000' }, realtimeArrivalList: [row(o)] })![0].directions[0].trains[0];
  assert.equal(one({ subwayId: '1002', barvlDt: '240' }).rawSec, 300);
  assert.equal(one({ subwayId: '1005', barvlDt: '240' }).rawSec, 240); // 5·6호선 measured accurate: as sent
  assert.equal(one({ subwayId: '1002', barvlDt: '0' }).rawSec, null); // no time stays no time
});

test('statusNow: a "전역 …" row says 곧 도착 once its own countdown is under a minute; other rows keep their words', () => {
  const t = (status: string) => ({ status }) as SubwayTrain;
  assert.equal(statusNow(t('전역 도착'), 40), '곧 도착');
  assert.equal(statusNow(t('전역 출발'), 59), '곧 도착');
  assert.equal(statusNow(t('전역 도착'), 90), '전역 도착');
  assert.equal(statusNow(t('전역 진입'), null), '전역 진입');
  assert.equal(statusNow(t('3정거장 전 · 범계'), 30), '3정거장 전 · 범계');
});

test('parseSubwayResponse: trains go by stops left, not by the per-destination order in ordkey (live 시청 2026-11-19 1호선 상행)', () => {
  const up = { subwayId: '1001', updnLine: '상행' };
  const lines = parseSubwayResponse(ok([
    row({ ...up, btrainNo: '0680', ordkey: '01002광운대0' }),
    row({ ...up, btrainNo: '1944', ordkey: '01033청량리0' }),
    row({ ...up, btrainNo: '0486', ordkey: '02004광운대0' }),
    row({ ...up, btrainNo: '1946', ordkey: '02036청량리0' }),
  ]))!;
  assert.deepEqual(lines[0].directions[0].trains.map(t => t.no), ['0680', '0486']); // not the 33-stop 청량리 train second
});

test('statusText: every status shape the arrival API and legStatus write, in each language; Korean unchanged', async () => {
  const { statusText, kindText, updnText } = await import('../lib/subway.ts');
  const { tFor } = await import('../lib/i18n/index.ts');
  const { stationName } = await import('../lib/station-names.ts');
  const ko = (s: string) => statusText(s, tFor('ko'), n => n);
  for (const s of ['진입 중', '도착', '전역 출발', '전역 진입', '전역 도착', '곧 도착', '3정거장 전', '3정거장 전 · 서초', '지금 서초', '평촌 출발',
    '범계 가는 중', '3정거장 전 · 범계 도착', '[5]번째 전역 (서초)']) assert.equal(ko(s), s);
  const en = (s: string) => statusText(s, tFor('en'), n => stationName(n, 'en'));
  assert.equal(en('전역 출발'), 'Left the previous station');
  assert.equal(en('1정거장 전'), '1 stop away');
  assert.equal(en('3정거장 전 · 강남 도착'), '3 stops away · At Gangnam');
  assert.equal(en('지금 강남'), 'Now at Gangnam');
  assert.equal(statusText('강남 출발', tFor('ja'), n => stationName(n, 'ja')), `${stationName('강남', 'ja')}を出発`);
  assert.equal(statusText('2정거장 전 · 강남', tFor('zh'), n => n), '还有2站 · 강남');
  assert.equal(kindText('특급', tFor('en')), 'Limited Express');
  assert.equal(kindText('ITX', tFor('en')), 'ITX');
  assert.equal(updnText('내선', tFor('ja')), '内回り');
  assert.equal(updnText('상행', tFor('ko')), '상행');
});

test('lineInk: 흰 글자가 읽힐 만큼만 어둡게, 이미 어두운 색은 그대로', () => {
  assert.equal(lineInk('#0052A4'), '#0052a4');
  const lum = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const l of Object.values(LINES)) assert.ok(1.05 / (lum(lineInk(l.color)) + 0.05) >= 4.49, l.name);
});
