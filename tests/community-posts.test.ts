import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePostInput, parseCommentInput, parseHandle, autoHandle, myPlaces, tickerItems, blockedText, groupReports, type PostRow, type ReportRow, groupByPlace } from '../lib/community.ts';

const now = Date.parse('2026-11-19T08:00:00+09:00');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const post = (o: Partial<PostRow> = {}): PostRow => ({ id: 1, place: 'bus_stop:seoul:100000385', placeName: '광화문', category: 'question', body: '470 아침 8시쯤 몇 분 간격으로 와요?',
  routeName: null, happenedAt: null, walkMin: null, title: null, spot: null, at: null, endsAt: null, photos: [], helpful: 0, comments: 0, createdAt: ago(10), handle: '파란버스 4821', author: 'a1', ...o });

test('parsePostInput: place, category and a body up to 500 characters', () => {
  const ok = parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'question', body: '  2호선 막차 몇 시예요?  ' });
  assert.deepEqual(ok, { ok: true, value: { place: 'subway_station:시청', placeName: '시청', category: 'question', title: '제목', body: '2호선 막차 몇 시예요?', routeName: null, happenedAt: null, walkMin: null, at: null, spot: null } });
  assert.equal(parsePostInput({ title: '제목', place: 'nowhere', placeName: 'x', category: 'question', body: 'hi' }).ok, false);
  assert.equal(parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'rant', body: 'hi' }).ok, false);
  assert.equal(parsePostInput({ title: ' ', place: 'subway_station:시청', placeName: '시청', category: 'news', body: '   ' }).ok, false);
  assert.deepEqual(parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'news', body: 'x'.repeat(501) }), { ok: false, error: '글은 500자까지 쓸 수 있어요.' });
});

test('parsePostInput: 맛집 keeps the walk; other kinds drop it. 분실물·안전 are gone for new posts (11-23), 생활정보·일상·취미 are new', () => {
  assert.equal(parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'lost', body: '검은 우산' }).ok, false);
  assert.equal(parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'safety', body: 'x' }).ok, false);
  for (const category of ['life', 'daily']) assert.ok(parsePostInput({ title: '제목', place: 'dong:1165010800', placeName: '서초동', category, body: '' }).ok);
  const food = parsePostInput({ title: '제목', place: 'bus_stop:gg:200000078', placeName: '역', category: 'food', body: '김밥집', walkMin: 2 });
  assert.ok(food.ok && food.value.walkMin === 2);
  const q = parsePostInput({ title: '제목', place: 'bus_stop:gg:200000078', placeName: '역', category: 'question', body: '?', walkMin: 2, routeName: '721' });
  assert.ok(q.ok && q.value.walkMin === null && q.value.routeName === null);
});

test('parsePostInput and parseCommentInput refuse phone numbers, links and swear words', () => {
  assert.deepEqual(parsePostInput({ title: '제목', place: 'subway_station:시청', placeName: '시청', category: 'news', body: '연락 010-1234-5678' }), { ok: false, error: '전화번호·링크·계좌번호와 욕설은 쓸 수 없어요.' });
  assert.equal(parseCommentInput({ body: '시발 왜 안 와' }).ok, false);
  assert.ok(blockedText('병신'));
  assert.deepEqual(parseCommentInput({ body: ' 6~8분 간격이에요 ' }), { ok: true, value: { body: '6~8분 간격이에요' } });
  assert.deepEqual(parseCommentInput({ body: 'x'.repeat(301) }), { ok: false, error: '댓글은 300자까지 쓸 수 있어요.' });
});

test('parseHandle: 2–12 letters or digits, spaces inside; autoHandle looks like 파란버스 4821', () => {
  assert.equal(parseHandle('  초록역 1290 '), '초록역 1290');
  assert.equal(parseHandle('a'), null);
  assert.equal(parseHandle('열세글자가넘는닉네임이에요요'), null);
  assert.equal(parseHandle('admin!!'), null);
  assert.equal(parseHandle('시발'), null);
  assert.match(autoHandle(() => 0.5), /^[가-힣]+(버스|열차|정류장|역) \d{4}$/);
  assert.equal(parseHandle(autoHandle(Math.random)) !== null, true);
});

test('myPlaces: favorites first, then alert stops and stations, no repeats', () => {
  const p = myPlaces(
    [{ region: 'seoul', id: '100000385', name: '광화문', alias: '회사 앞' }],
    [{ name: '시청' }],
    [{ region: 'seoul', station_id: '100000385', station_name: '광화문' }, { region: 'gg', station_id: '200000078', station_name: '수원역' }],
    [{ name: '시청' }, { name: '강남' }],
  );
  assert.deepEqual(p.map(x => [x.key, x.name, x.mode]), [
    ['bus_stop:seoul:100000385', '회사 앞', 'bus'], ['subway_station:시청', '시청역', 'subway'],
    ['bus_stop:gg:200000078', '수원역', 'bus'], ['subway_station:강남', '강남역', 'subway'],
  ]);
});

test('tickerItems: reports and posts of the last 24 hours together, newest first', () => {
  const r: ReportRow = { id: 7, targetId: '1', targetName: '721', kind: 'full', car: null, note: null, createdAt: ago(5), votes: 0 };
  const items = tickerItems(groupReports([r]), [post(), post({ id: 2, createdAt: ago(25 * 60) })], now);
  assert.deepEqual(items, [
    { emoji: '🚫', text: '721 만차라 지나갔어요', meta: '5분 전' },
    { emoji: '❓', text: '470 아침 8시쯤 몇 분 간격으로 와요?', meta: '10분 전' },
  ]);
});

test('groupByPlace: each place grouped on its own, its name leading the line, newest first', () => {
  const t0 = Date.parse('2026-11-19T08:30:00+09:00'), at = (m: number) => new Date(t0 - m * 60_000).toISOString();
  const r = (id: number, place: string, placeName: string, m: number, note: string | null = null) =>
    ({ id, place, placeName, targetId: '1', targetName: '721', kind: 'full', car: null, note, createdAt: at(m), votes: 0 });
  const g = groupByPlace([r(1, 'bus_stop:seoul:1', '광화문역', 10), r(2, 'subway_station:시청', '시청역', 3, '4-2칸 여유'), r(3, 'bus_stop:seoul:1', '광화문역', 5)]);
  assert.deepEqual(g.map(x => [x.id, x.count, x.note]), [[2, 1, '시청역 · 4-2칸 여유'], [3, 2, '광화문역']]);
});

test('타유 운영 board: plain categories only, no location, name fixed by the server', async () => {
  const { BOARD, parsePlace, parseReportInput } = await import('../lib/community.ts');
  assert.deepEqual(parsePlace(BOARD.key), { kind: 'board', mode: null });
  assert.equal(parsePlace('board:other'), null);
  const r = parsePostInput({ place: BOARD.key, placeName: '아무 이름', category: 'question', title: '알림이 두 번 와요', body: '' });
  assert.ok(r.ok && r.value.placeName === '타유 운영');
  assert.equal(parsePostInput({ place: BOARD.key, placeName: 'x', category: 'parking', title: '불법 주차', body: '', at: { lat: 37.5, lng: 127 } }).ok, false);
  assert.equal(parsePostInput({ place: BOARD.key, placeName: 'x', category: 'question', title: '위치', body: '', at: { lat: 37.5, lng: 127 } }).ok, false);
  assert.equal(parseReportInput({ place: BOARD.key, placeName: 'x', kind: 'crowded' }).ok, false); // no stop reports on the board
});
