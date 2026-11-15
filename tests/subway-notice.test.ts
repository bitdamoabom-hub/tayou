import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntceUrl, noticesFromApi, isUrgent, isResolved, activeAt, liveNotices, forStation, pushableNotices, noticeTargets, noticeMessage,
  type Notice } from '../lib/subway-notice.ts';

// Shaped like real getNtceList items (2026-11 samples): situation times are usually null.
const item = (over: Record<string, unknown> = {}) => ({
  noftTtl: '7호선 석남방면 차량고장으로 지연운행 알림',
  noftCn: '7호선 석남방면 차량고장으로 열차가 지연운행 중입니다. [서울교통공사]  11-01 13:40:02',
  noftOcrnDt: '2026-11-01T13:40:02', lineNmLst: '7호선', stnSctnCdLst: '2741', crtrYmd: '20261101', noftSeCd: '2', nonstopYn: 'N',
  upbdnbSe: null, xcseSitnBgngDt: null, xcseSitnEndDt: null, ...over,
});
const ok = (items: unknown) => ({ response: { header: { resultCode: '00', resultMsg: 'NORMAL_CODE' }, body: { totalCount: 1, items: { item: items } } } });
const kst = (s: string) => Date.parse(s + '+09:00');
const n = (over: Partial<Notice> = {}): Notice => ({
  id: 'a', lines: ['2호선'], stnCodes: ['0234'], updn: '', title: '2호선 신도림역 열차 지연', body: '신호장애로 지연',
  kind: '5', nonstop: false, startsAt: kst('2026-11-15T08:12:00'), endsAt: null, ...over,
});

test('ntceUrl: key appended as given (already URL-encoded), JSON, 100 rows, yesterday..today in KST', () => {
  const s = ntceUrl('K%2BY%3D', new Date('2026-11-15T00:30:00Z')); // 09:30 KST
  assert.match(s, /[?&]serviceKey=K%2BY%3D(&|$)/);
  const u = new URL(s);
  assert.equal(u.origin + u.pathname, 'https://apis.data.go.kr/B553766/ntce/getNtceList');
  assert.equal(u.searchParams.get('dataType'), 'JSON');
  assert.equal(u.searchParams.get('numOfRows'), '100');
  assert.equal(u.searchParams.get('srchStartNoftOcrnYmd'), '20261114');
  assert.equal(u.searchParams.get('srchEndNoftOcrnYmd'), '20261115');
  // 23:30 UTC = 08:30 KST the next day
  assert.equal(new URL(ntceUrl('K', new Date('2026-11-14T23:30:00Z'))).searchParams.get('srchEndNoftOcrnYmd'), '20261115');
});

test('noticesFromApi: a real-shaped item → clean notice (start = notice time, body without the stamp)', async () => {
  const [x] = (await noticesFromApi(ok([item()])))!;
  assert.deepEqual({ ...x, id: '' }, {
    id: '', lines: ['7호선'], stnCodes: ['2741'], updn: '', title: '7호선 석남방면 차량고장으로 지연운행 알림',
    body: '7호선 석남방면 차량고장으로 열차가 지연운행 중입니다.', kind: '2', nonstop: false,
    startsAt: kst('2026-11-01T13:40:02'), endsAt: null,
  });
  assert.match(x.id, /^[0-9a-f]{16}$/);
});

test('noticesFromApi: re-posts (same title, lines, day) collapse into the latest; another day is another notice', async () => {
  const later = item({ noftOcrnDt: '2026-11-01T14:02:00', noftCn: '계속 지연 중입니다.' });
  const res = (await noticesFromApi(ok([later, item()])))!;
  assert.equal(res.length, 1);
  assert.equal(res[0].startsAt, kst('2026-11-01T14:02:00'));
  assert.equal(res[0].body, '계속 지연 중입니다.');
  const [a] = (await noticesFromApi(ok([item()])))!;
  const [b] = (await noticesFromApi(ok([item({ noftOcrnDt: '2026-11-02T08:00:00' })])))!;
  assert.notEqual(a.id, b.id);
});

test('noticesFromApi: single object, spaced lists, empty lines, 전구간, situation end', async () => {
  const [x] = (await noticesFromApi(ok(item({ lineNmLst: '1호선, 4호선', stnSctnCdLst: '전구간', upbdnbSe: '내선, 외선', nonstopYn: 'Y',
    xcseSitnEndDt: '2026-11-01T15:00:00' }))))!;
  assert.deepEqual(x.lines, ['1호선', '4호선']);
  assert.deepEqual(x.stnCodes, ['전구간']);
  assert.equal(x.updn, '내선,외선');
  assert.equal(x.nonstop, true);
  assert.equal(x.endsAt, kst('2026-11-01T15:00:00'));
  const [y] = (await noticesFromApi(ok([item({ lineNmLst: '', xcseSitnBgngDt: '2026-11-01T05:00:00' })])))!;
  assert.deepEqual(y.lines, []);
  assert.equal(y.startsAt, kst('2026-11-01T05:00:00'));
});

test('noticesFromApi: no time → dropped; empty list → []; error or garbage → null', async () => {
  assert.deepEqual(await noticesFromApi(ok([item({ noftOcrnDt: null })])), []);
  assert.deepEqual(await noticesFromApi({ response: { header: { resultCode: '00' }, body: { totalCount: 0, items: { item: [] } } } }), []);
  assert.deepEqual(await noticesFromApi({ response: { header: { resultCode: '03', resultMsg: 'NODATA_ERROR' } } }), []);
  assert.equal(await noticesFromApi({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR' } } }), null);
  assert.equal(await noticesFromApi({ response: { header: { resultCode: '30' } } }), null);
  assert.equal(await noticesFromApi(null), null);
});

test('isUrgent: incident codes 1–6 and nonstop; resolutions and planned (7, 8) are not', () => {
  assert.equal(isUrgent(n({ kind: '2', title: '7호선 석남방면 차량고장으로 지연운행 알림' })), true);
  assert.equal(isUrgent(n({ kind: '1', title: '1호선 청량리역 승강장 연기 발생' })), true);
  assert.equal(isUrgent(n({ kind: '6', nonstop: true, title: '2호선 이대역 내, 외선 무정차 통과중' })), true);
  assert.equal(isUrgent(n({ kind: '2', title: '7호선 차량고장 조치완료, 전구간 정상운행 재개' })), false);
  assert.equal(isUrgent(n({ kind: '6', nonstop: true, title: '5호선 여의나루역 무정차 통과 종료' })), false);
  assert.equal(isUrgent(n({ kind: '3', title: '2호선 신도림역 출고열차 탈선 복구완료 및 열차 정상운행' })), false);
  assert.equal(isUrgent(n({ kind: '7', title: '1호선 열차운행계획 일부 조정 알림' })), false);
  assert.equal(isUrgent(n({ kind: '8', title: '2026년 설 명절 연휴 기간 열차 운행 조정 알림' })), false);
  assert.equal(isUrgent(n({ kind: '', title: '3호선 열차운행 지연' })), true);
  assert.equal(isUrgent(n({ kind: '', title: '역사 엘리베이터 공사 안내', body: '' })), false);
});

test('activeAt: no end = 3 h; an end = until 30 min after; a resolution notice = 30 min', () => {
  assert.equal(activeAt(n(), kst('2026-11-15T08:11:00')), false);
  assert.equal(activeAt(n(), kst('2026-11-15T11:11:00')), true);
  assert.equal(activeAt(n(), kst('2026-11-15T11:12:00')), false);
  const ends = n({ endsAt: kst('2026-11-15T09:00:00') });
  assert.equal(activeAt(ends, kst('2026-11-15T09:29:00')), true);
  assert.equal(activeAt(ends, kst('2026-11-15T09:30:00')), false);
  const done = n({ title: '2호선 신호장애 조치완료' });
  assert.equal(isResolved(done), true);
  assert.equal(activeAt(done, kst('2026-11-15T08:41:00')), true);
  assert.equal(activeAt(done, kst('2026-11-15T08:42:00')), false);
});

test('liveNotices: a later resolution on the same line and station (or 전구간) ends an incident; elsewhere it does not', () => {
  const now = kst('2026-11-15T08:40:00');
  const inc = n({ id: 'inc' });
  const fixHere = n({ id: 'fix', title: '2호선 신도림역 열차 정상운행', startsAt: kst('2026-11-15T08:30:00') });
  const fixAll = n({ id: 'fixall', title: '2호선 정상운행 재개', stnCodes: ['전구간'], startsAt: kst('2026-11-15T08:30:00') });
  const fixOther = n({ id: 'fixo', title: '2호선 이대역 운행재개', stnCodes: ['0241'], startsAt: kst('2026-11-15T08:30:00') });
  const fixBefore = n({ id: 'fixb', title: '2호선 신도림역 정상운행', startsAt: kst('2026-11-15T08:00:00') });
  const ids = (xs: Notice[]) => liveNotices(xs, now).map(x => x.id);
  assert.deepEqual(ids([inc, fixHere]), ['fix']);
  assert.deepEqual(ids([inc, fixAll]), ['fixall']);
  assert.deepEqual(ids([inc, fixOther]), ['inc', 'fixo']);
  assert.deepEqual(ids([inc, fixBefore]), ['inc']);
  assert.deepEqual(pushableNotices([inc, fixOther], now).map(x => x.id), ['inc']);
});

test('forStation: live notices on this station\'s lines; nonstop here first, then newest', () => {
  const now = kst('2026-11-15T08:30:00');
  const old = n({ id: 'old', startsAt: kst('2026-11-15T08:00:00') });
  const newer = n({ id: 'new', title: '2호선 다른 지연', stnCodes: ['0240'], startsAt: kst('2026-11-15T08:20:00') });
  const here = n({ id: 'here', nonstop: true, title: '2호선 강남역 무정차 통과 중', stnCodes: ['0222'], startsAt: kst('2026-11-15T07:50:00') });
  const other = n({ id: 'l4', lines: ['4호선'] });
  const done = n({ id: 'done', endsAt: kst('2026-11-15T07:00:00') });
  assert.deepEqual(forStation([old, newer, here, other, done], ['2호선', '신분당선'], ['0222', '4307'], now).map(x => x.id), ['here', 'new', 'old']);
});

test('noticeTargets: users on that line, once each, max 3 a day, 05:30–24:00 KST', () => {
  const a = n({ id: 'a' }), b = n({ id: 'b', lines: ['4호선'] });
  const users = [
    { userId: 1, lines: ['2호선'], todayCount: 0, sent: [] },
    { userId: 2, lines: ['2호선', '4호선'], todayCount: 0, sent: ['a'] },
    { userId: 3, lines: ['2호선', '4호선'], todayCount: 2, sent: [] },
    { userId: 4, lines: ['1호선'], todayCount: 0, sent: [] },
  ];
  assert.deepEqual(noticeTargets([a, b], users, kst('2026-11-15T08:30:00')).map(t => `${t.userId}:${t.notice.id}`), ['1:a', '2:b', '3:a']);
  assert.deepEqual(noticeTargets([a], users, kst('2026-11-15T05:29:00')), []);
  assert.equal(noticeTargets([a], users, kst('2026-11-15T05:30:00')).length, 2);
  assert.equal(noticeTargets([a], users, kst('2026-11-15T23:59:00')).length, 2);
  assert.deepEqual(noticeTargets([a], users, kst('2026-11-16T00:10:00')), []);
});

test('noticeMessage: icon + title, then the time and the body cut to 60 chars', () => {
  assert.equal(noticeMessage(n()), '⚠️ 2호선 신도림역 열차 지연\n08:12 · 신호장애로 지연');
  assert.equal(noticeMessage(n({ body: '가'.repeat(70) })).split('\n')[1], `08:12 · ${'가'.repeat(59)}…`);
  assert.match(noticeMessage(n({ nonstop: true })), /^⛔ /);
  assert.equal(noticeMessage(n({ body: '' })).split('\n')[1], '08:12');
});
