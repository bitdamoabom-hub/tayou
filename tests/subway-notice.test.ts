import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntceUrl, noticesFromApi, isUrgent, activeAt, forStation, noticeTargets, noticeMessage, type Notice } from '../lib/subway-notice.ts';

// One item of getNtceList as documented (data.go.kr 15144070). Real samples replace this once the key works.
const item = (over: Record<string, string> = {}) => ({
  noftTtl: '2호선 신도림역 열차 지연 안내', noftCn: '<p>신도림역 신호장애로 열차 운행이 지연되고 있습니다.</p>',
  noftOcrnDt: '2026-11-15 08:10:00', lineNmLst: '2호선', stnSctnCdLst: '0234,0235', upbdnbSe: '내선',
  xcseSitnBgngDt: '2026-11-15T08:12:00', xcseSitnEndDt: '', noftSeCd: '1', nonstopYn: 'N', crtrYmd: '20261115', ...over,
});
const ok = (items: unknown) => ({ response: { header: { resultCode: '00', resultMsg: 'NORMAL SERVICE' }, body: { totalCount: 1, items: { item: items } } } });
const kst = (s: string) => Date.parse(s + '+09:00');
const n = (over: Partial<Notice> = {}): Notice => ({
  id: 'a', lines: ['2호선'], stnCodes: ['0234'], updn: '내선', title: '2호선 신도림역 열차 지연 안내', body: '신호장애로 지연',
  kind: '1', nonstop: false, startsAt: kst('2026-11-15T08:12:00'), endsAt: null, ...over,
});

test('ntceUrl: JSON, 100 rows, yesterday..today in KST', () => {
  const u = new URL(ntceUrl('K+Y', new Date('2026-11-15T00:30:00Z'))); // 09:30 KST
  assert.equal(u.origin + u.pathname, 'https://apis.data.go.kr/B553766/ntce/getNtceList');
  assert.equal(u.searchParams.get('serviceKey'), 'K+Y');
  assert.equal(u.searchParams.get('dataType'), 'JSON');
  assert.equal(u.searchParams.get('numOfRows'), '100');
  assert.equal(u.searchParams.get('srchStartNoftOcrnYmd'), '20261114');
  assert.equal(u.searchParams.get('srchEndNoftOcrnYmd'), '20261115');
  // 23:30 UTC = 08:30 KST the next day
  assert.equal(new URL(ntceUrl('K', new Date('2026-11-14T23:30:00Z'))).searchParams.get('srchEndNoftOcrnYmd'), '20261115');
});

test('noticesFromApi: one item → a clean notice', async () => {
  const [x] = (await noticesFromApi(ok([item()])))!;
  assert.deepEqual({ ...x, id: '' }, {
    id: '', lines: ['2호선'], stnCodes: ['0234', '0235'], updn: '내선', title: '2호선 신도림역 열차 지연 안내',
    body: '신도림역 신호장애로 열차 운행이 지연되고 있습니다.', kind: '1', nonstop: false,
    startsAt: kst('2026-11-15T08:12:00'), endsAt: null,
  });
  assert.match(x.id, /^[0-9a-f]{16}$/);
});

test('noticesFromApi: id is stable for the same title + start + lines, different otherwise', async () => {
  const [a] = (await noticesFromApi(ok([item()])))!;
  const [b] = (await noticesFromApi(ok([item({ noftCn: '수정된 내용', xcseSitnEndDt: '2026-11-15T09:00:00' })])))!;
  const [c] = (await noticesFromApi(ok([item({ xcseSitnBgngDt: '2026-11-15T09:12:00' })])))!;
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
});

test('noticesFromApi: a single item may come as an object, lists are split and line names normalized', async () => {
  const [x] = (await noticesFromApi(ok(item({ lineNmLst: '02호선, 4호선', stnSctnCdLst: '', upbdnbSe: '상행,하행', nonstopYn: 'Y' }))))!;
  assert.deepEqual(x.lines, ['2호선', '4호선']);
  assert.deepEqual(x.stnCodes, []);
  assert.equal(x.updn, '상행,하행');
  assert.equal(x.nonstop, true);
});

test('noticesFromApi: end time is read; start falls back to the notice time', async () => {
  const [x] = (await noticesFromApi(ok([item({ xcseSitnBgngDt: '', xcseSitnEndDt: '2026-11-15T09:30:00' })])))!;
  assert.equal(x.startsAt, kst('2026-11-15T08:10:00'));
  assert.equal(x.endsAt, kst('2026-11-15T09:30:00'));
});

test('noticesFromApi: no time at all → dropped; empty list → []; error or garbage → null', async () => {
  assert.deepEqual(await noticesFromApi(ok([item({ xcseSitnBgngDt: '', noftOcrnDt: '' })])), []);
  assert.deepEqual(await noticesFromApi({ response: { header: { resultCode: '00' }, body: { totalCount: 0, items: '' } } }), []);
  assert.deepEqual(await noticesFromApi({ response: { header: { resultCode: '03', resultMsg: 'NODATA_ERROR' } } }), []);
  assert.equal(await noticesFromApi({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR' } } }), null);
  assert.equal(await noticesFromApi({ response: { header: { resultCode: '30' } } }), null);
  assert.equal(await noticesFromApi(null), null);
});

test('isUrgent: nonstop or delay/stop/accident words; schedule notices are not', () => {
  assert.equal(isUrgent(n()), true);
  assert.equal(isUrgent(n({ title: '4호선 무정차 통과 안내', body: '' })), true);
  assert.equal(isUrgent(n({ title: '안내', body: '', nonstop: true })), true);
  assert.equal(isUrgent(n({ title: '1호선 운행 중단', body: '' })), true);
  assert.equal(isUrgent(n({ title: '3호선 열차 운행 조정', body: '' })), true);
  assert.equal(isUrgent(n({ title: '5호선 차량 고장', body: '' })), true);
  assert.equal(isUrgent(n({ title: '연말 열차 시간표 변경 안내', body: '' })), false);
  assert.equal(isUrgent(n({ title: '역사 엘리베이터 공사 안내', body: '' })), false);
});

test('activeAt: from start until 30 min after the end; no end = 3 h after start', () => {
  const x = n({ endsAt: kst('2026-11-15T09:00:00') });
  assert.equal(activeAt(x, kst('2026-11-15T08:11:00')), false);
  assert.equal(activeAt(x, kst('2026-11-15T08:12:00')), true);
  assert.equal(activeAt(x, kst('2026-11-15T09:29:00')), true);
  assert.equal(activeAt(x, kst('2026-11-15T09:30:00')), false);
  assert.equal(activeAt(n(), kst('2026-11-15T11:11:00')), true);
  assert.equal(activeAt(n(), kst('2026-11-15T11:12:00')), false);
});

test('forStation: active notices on this station\'s lines; nonstop here first, then newest', () => {
  const now = kst('2026-11-15T08:30:00');
  const old = n({ id: 'old', startsAt: kst('2026-11-15T08:00:00') });
  const newer = n({ id: 'new', startsAt: kst('2026-11-15T08:20:00') });
  const here = n({ id: 'here', nonstop: true, stnCodes: ['0222'], startsAt: kst('2026-11-15T07:50:00') });
  const elsewhere = n({ id: 'far', nonstop: true, stnCodes: ['0999'], startsAt: kst('2026-11-15T07:40:00') });
  const other = n({ id: 'l4', lines: ['4호선'] });
  const done = n({ id: 'done', endsAt: kst('2026-11-15T07:00:00') });
  assert.deepEqual(forStation([old, newer, here, elsewhere, other, done], ['2호선'], ['0222'], now).map(x => x.id), ['here', 'new', 'old', 'far']);
});

test('noticeTargets: urgent + active, users on that line, once each, max 3 a day, 05:30–24:00 KST', () => {
  const now = kst('2026-11-15T08:30:00');
  const a = n({ id: 'a' }), b = n({ id: 'b', lines: ['4호선'] }), sched = n({ id: 's', title: '시간표 변경 안내', body: '' });
  const users = [
    { userId: 1, lines: ['2호선'], todayCount: 0, sent: [] },
    { userId: 2, lines: ['2호선', '4호선'], todayCount: 0, sent: ['a'] },
    { userId: 3, lines: ['2호선', '4호선'], todayCount: 2, sent: [] },
    { userId: 4, lines: ['1호선'], todayCount: 0, sent: [] },
  ];
  assert.deepEqual(noticeTargets([a, b, sched], users, now).map(t => `${t.userId}:${t.notice.id}`), ['1:a', '2:b', '3:a']);
  const early = n({ id: 'e', startsAt: kst('2026-11-15T05:00:00') });
  assert.deepEqual(noticeTargets([early], users, kst('2026-11-15T05:29:00')), []);
  assert.equal(noticeTargets([early], users, kst('2026-11-15T05:30:00')).length, 3);
  const late = n({ id: 'l', startsAt: kst('2026-11-15T23:50:00') });
  assert.equal(noticeTargets([late], users, kst('2026-11-15T23:59:00')).length, 3);
  assert.deepEqual(noticeTargets([late], users, kst('2026-11-16T00:10:00')), []);
});

test('noticeMessage: icon + title, then start time and the body cut to 60 chars', () => {
  assert.equal(noticeMessage(n()), '⚠️ 2호선 신도림역 열차 지연 안내\n08:12부터 · 신호장애로 지연');
  assert.equal(noticeMessage(n({ nonstop: true, body: '가'.repeat(70) })).split('\n')[1], `08:12부터 · ${'가'.repeat(59)}…`);
  assert.match(noticeMessage(n({ nonstop: true })), /^⛔ /);
});
