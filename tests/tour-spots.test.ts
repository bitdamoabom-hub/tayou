import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRPORTS, SPOTS } from '../lib/tour-spots.ts';
import { LANGS } from '../lib/i18n/index.ts';

test('every shortcut has a name per language', () => {
  for (const s of [...SPOTS, ...AIRPORTS]) for (const l of LANGS) assert.ok(s.name[l], `${s.key} ${l}`);
});

test('nearbySights: popular sights near me first, then the nearest others, the same place once', async () => {
  const { nearbySights } = await import('../lib/tour-spots.ts');
  const anguk = { lng: 126.985, lat: 37.576 };
  const near = [{ code: 'talbang', lng: 126.9851, lat: 37.5761 }, { code: 'gbg', lng: 126.977, lat: 37.5776 }, { code: 'craft', lng: 126.9845, lat: 37.5765 }];
  const got = nearbySights(anguk, near).map(x => ('key' in x ? x.key : x.code));
  assert.deepEqual(got, ['bukchon', 'gyeongbokgung', 'myeongdong', 'talbang', 'craft']);
  assert.deepEqual(nearbySights({ lng: 127.2, lat: 37.3 }, []), []); // far from Seoul: none
});
