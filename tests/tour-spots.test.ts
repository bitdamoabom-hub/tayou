import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRPORTS, SPOTS, spotHref } from '../lib/tour-spots.ts';
import { parseLngLat } from '../lib/geo.ts';
import { LANGS } from '../lib/i18n/index.ts';

test('every shortcut has a name per language and a link the map reads back', () => {
  for (const s of [...SPOTS, ...AIRPORTS]) {
    for (const l of LANGS) assert.ok(s.name[l], `${s.key} ${l}`);
    const q = new URL(spotHref(s, 'zh'), 'https://x').searchParams;
    assert.deepEqual(parseLngLat(q.get('to')), { lng: s.lng, lat: s.lat });
    assert.equal(q.get('name'), s.name.zh);
  }
});
