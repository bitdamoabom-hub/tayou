import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askable, lastLines } from '../lib/home-ask.ts';
import { parseSeen, pushSeen, type Seen } from '../lib/seen.ts';
import type { Arrival } from '../lib/alert-logic.ts';

const bus = (id: string, locationNo1: number | null, sec: number | null) => ({ id, sec, a: { locationNo1 } as Arrival });

test('askable: 이미 3정거장 안에 왔거나 2분 안에 오는 버스는 빼고, 켜 둔 버스는 가까이 와도 남긴다', () => {
  const rows = [bus('가까움', 2, 200), bus('곧', 5, 90), bus('알맞음', 6, 500), bus('멀리', 12, 900), { id: '정보 없음', sec: null, a: null }];
  assert.equal(askable(rows, () => false)?.id, '알맞음');
  assert.equal(askable(rows, r => r.id === '가까움')?.id, '가까움');
  assert.equal(askable(rows.slice(0, 2), () => false), undefined);
});

test('lastLines: 나갈 시각, 걸어서 못 타는 막차는 빼고, 시간표 없는 노선은 따로', () => {
  const got = lastLines({ '1002|내선': { time: '24:46:00', dest: '서울대입구' }, '1002|외선': { time: '22:45:00', dest: '삼성' }, '1077|상행': null }, 7, '22:40:00');
  assert.deepEqual(got.map(l => [l.id, l.known, l.rows.length]), [['1002', true, 1], ['1077', false, 0]]);
  assert.deepEqual({ ...got[0].rows[0] }, { updn: '내선', time: '24:46:00', dest: '서울대입구', leave: '00:38', now: false, left: 126 });
});

test('lastLines: 자정이 지나도 맞고, 여유가 없으면 지금', () => {
  const [l] = lastLines({ '1002|내선': { time: '24:46:00', dest: '' } }, 7, '00:38:00');
  assert.equal(l.rows[0].now, true);
  assert.equal(lastLines({ '1002|내선': { time: '24:46:00', dest: '' } }, 7, '00:39:30')[0].rows.length, 0);
});

test('아까 본 곳: 같은 곳은 맨 앞으로, 하루 지난 것·다른 사이트 주소·깨진 값은 버린다', () => {
  const s = (key: string, at: number, href = '/subway?station=a'): Seen => ({ key, kind: 'station', name: key, href, at });
  const day = 24 * 3600_000;
  assert.deepEqual(pushSeen([s('a', 1), s('b', 2)], s('b', 3)).map(x => [x.key, x.at]), [['b', 3], ['a', 1]]);
  assert.deepEqual(parseSeen(JSON.stringify([s('a', day), s('old', 0), s('x', day, '//evil.test'), s('y', day, 'javascript:alert(1)'), null, 3]), day + 1).map(x => x.key), ['a']);
  assert.deepEqual(parseSeen('{', 0), []);
});
