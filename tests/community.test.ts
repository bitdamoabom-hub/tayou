import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlace, parseReportInput, blockedText, groupReports, tickerItems, chipsFor, agoText, ttlMin, myReportIn, type ReportRow } from '../lib/community.ts';

test('parsePlace: bus stops by region and id, subway stations by name', () => {
  assert.deepEqual(parsePlace('bus_stop:seoul:100000385'), { kind: 'bus_stop', mode: 'bus' });
  assert.deepEqual(parsePlace('bus_stop:gg:200000078'), { kind: 'bus_stop', mode: 'bus' });
  assert.deepEqual(parsePlace('subway_station:시청'), { kind: 'subway_station', mode: 'subway' });
  for (const bad of ['', 'bus_stop:x:1', 'bus_stop:seoul:abc', 'subway_station:', `subway_station:${'가'.repeat(31)}`, 'post:1', 'subway_station:a<b'])
    assert.equal(parsePlace(bad), null, bad);
});

test('blockedText: phone numbers, links and account numbers', () => {
  for (const s of ['010-1234-5678', '01012345678', '연락 010 1234 5678', 'http://x.co', 'www.naver.com', 'abc.kr/xyz', '계좌 110-123-456789'])
    assert.equal(blockedText(s), true, s);
  for (const s of ['뒷문 쪽은 여유 있어요', '4-2칸 여유', '7시 50분 전에 타면 자리 있어요', '721 만차'])
    assert.equal(blockedText(s), false, s);
});

const base = { place: 'bus_stop:seoul:100000385', placeName: '광화문역', targetId: '100100118', targetName: '721', kind: 'full' };
test('parseReportInput: kind must fit the place; note 60 chars, no contact info; car only on subway', () => {
  assert.deepEqual(parseReportInput(base), { ok: true, value: { ...base, car: null, note: null } });
  assert.deepEqual(parseReportInput({ ...base, targetId: null, targetName: null, kind: 'closed', note: ' 공사 중 ' }),
    { ok: true, value: { ...base, targetId: null, targetName: null, kind: 'closed', car: null, note: '공사 중' } });
  assert.equal(parseReportInput({ ...base, kind: 'delay' }).ok, false); // subway kind on a bus stop
  assert.equal(parseReportInput({ ...base, note: 'a'.repeat(61) }).ok, false);
  assert.deepEqual(parseReportInput({ ...base, note: '010-1234-5678' }), { ok: false, error: '전화번호·링크·계좌번호는 쓸 수 없어요.' });
  assert.equal(parseReportInput({ ...base, car: '4-2' }).ok, false);
  const sub = { place: 'subway_station:시청', placeName: '시청', targetId: '1002:내선', targetName: '2호선 내선', kind: 'packed', car: '4-2' };
  assert.equal(parseReportInput(sub).ok, true);
  assert.equal(parseReportInput({ ...sub, car: '44-22' }).ok, false);
  assert.equal(parseReportInput({ ...sub, kind: 'full' }).ok, false);
  assert.equal(parseReportInput(null).ok, false);
});

test('ttlMin: crowding an hour, delays 90 minutes, closures 3 hours', () => {
  assert.equal(ttlMin('full'), 60);
  assert.equal(ttlMin('late'), 90);
  assert.equal(ttlMin('stopped'), 180);
});

const now = Date.parse('2026-11-19T08:30:00+09:00');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const row = (o: Partial<ReportRow>): ReportRow =>
  ({ id: 1, targetId: '100100118', targetName: '721', kind: 'full', car: null, note: null, createdAt: ago(5), votes: 0, ...o });

test('groupReports: same target and kind make one line, counting reports and 저도요, newest first', () => {
  const g = groupReports([
    row({ id: 1, createdAt: ago(12) }), row({ id: 2, createdAt: ago(5), votes: 1 }),
    row({ id: 3, targetId: '100100058', targetName: '470', kind: 'seats', createdAt: ago(8), note: '뒷문 쪽 여유' }),
  ]);
  assert.deepEqual(g.map(x => [x.targetName, x.kind, x.count, x.id]), [['721', 'full', 3, 2], ['470', 'seats', 1, 3]]);
  assert.equal(g[0].at, ago(5));
  assert.equal(g[1].note, '뒷문 쪽 여유');
});

test('myReportIn: finds my own report in a line even when someone else sent the newest one', () => {
  const [full, seats] = groupReports([row({ id: 1, createdAt: ago(12) }), row({ id: 2, createdAt: ago(5) }), row({ id: 3, kind: 'seats', createdAt: ago(20) })]);
  assert.equal(myReportIn(full, [{ id: 9 }, { id: 1 }])?.id, 1);
  assert.equal(myReportIn(seats, [{ id: 1 }]), undefined);
  assert.equal(myReportIn(full, []), undefined);
});

test('tickerItems: up to 6 lines, newest first, with who and when', () => {
  const g = groupReports([row({ votes: 2 }), row({ id: 3, targetName: null, targetId: null, kind: 'closed', createdAt: ago(40) })]);
  assert.deepEqual(tickerItems(g, [], now), [
    { emoji: '🚫', text: '721 만차라 지나갔어요', meta: '3명 · 5분 전' },
    { emoji: '⛔', text: '정류장 이용 불가', meta: '40분 전' },
  ]);
  const many = groupReports(Array.from({ length: 9 }, (_, i) => row({ id: i, targetId: String(i), targetName: String(i), createdAt: ago(i) })));
  assert.equal(tickerItems(many, [], now).length, 6);
});

test('tickerItems: a subway report names its car', () => {
  const g = groupReports([row({ targetId: '1002:내선', targetName: '2호선 내선', kind: 'roomy', car: '4-2' })]);
  assert.equal(tickerItems(g, [], now)[0].text, '2호선 내선 여유 있어요 · 4-2칸');
});

test('chipsFor: short chips for one route or direction', () => {
  const g = groupReports([row({ votes: 2 }), row({ id: 2, kind: 'seats', createdAt: ago(9) }), row({ id: 3, targetId: 'x', targetName: '470' })]);
  assert.deepEqual(chipsFor(g, '100100118'), [{ text: '만차 3', tone: 'bad' }, { text: '자리 1', tone: 'ok' }]);
  assert.deepEqual(chipsFor(g, 'none'), []);
});

test('agoText', () => {
  assert.equal(agoText(now - 20_000, now), '방금');
  assert.equal(agoText(now - 5 * 60_000, now), '5분 전');
  assert.equal(agoText(now - 70 * 60_000, now), '1시간 전');
  assert.equal(agoText(now - 30 * 3600_000, now), '어제'); // posts stay: days, not 30시간
  assert.equal(agoText(now - 3 * 86400_000, now), '3일 전');
});
