import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletePhotos, movePhotos, newPhotoKey, putPhoto } from '../lib/photos-server.ts';

process.env.PHOTO_WORKER_URL = 'https://photos.example';
process.env.PHOTO_SECRET = 'shh';
const K = 'b'.repeat(32) + '.jpg';

function spy(status = 200) {
  const calls: { url: string; method: string; secret: string | null; body: string | null }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', secret: new Headers(init.headers).get('X-Photo-Secret'),
      body: typeof init.body === 'string' ? init.body : null });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { calls, f };
}

test('putPhoto: PUT /up/<key> with the secret; false when the Worker fails', async () => {
  const s = spy(201);
  assert.equal(await putPhoto(K, new Uint8Array([1]), s.f), true);
  assert.deepEqual([s.calls[0].url, s.calls[0].method, s.calls[0].secret], [`https://photos.example/up/${K}`, 'PUT', 'shh']);
  assert.equal(await putPhoto(K, new Uint8Array([1]), spy(500).f), false);
});

test('movePhotos and deletePhotos: nothing to do = no call; otherwise one call with the keys', async () => {
  const s = spy();
  await movePhotos([], 'held', s.f);
  await deletePhotos([], s.f);
  assert.equal(s.calls.length, 0);
  await movePhotos([K], 'held', s.f);
  await deletePhotos([K], s.f);
  assert.deepEqual(s.calls.map(c => [c.url, c.method, c.body]), [
    ['https://photos.example/move', 'POST', JSON.stringify({ keys: [K], to: 'held' })],
    ['https://photos.example/delete', 'POST', JSON.stringify({ keys: [K] })],
  ]);
});

test('newPhotoKey: 32 hex characters and .jpg, different every time', () => {
  const a = newPhotoKey(), b = newPhotoKey();
  assert.match(a, /^[0-9a-f]{32}\.jpg$/);
  assert.notEqual(a, b);
});
