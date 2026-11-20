import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { type Bucket } from '../photos/src/index.ts';

function fakeBucket(): Bucket & { keys: () => string[] } {
  const m = new Map<string, Uint8Array>();
  return {
    keys: () => [...m.keys()],
    async get(k) { const v = m.get(k); return v ? { body: null, arrayBuffer: async () => v.slice().buffer } : null; },
    async put(k, v) { m.set(k, new Uint8Array(v)); },
    async delete(k) { for (const x of [k].flat()) m.delete(x); },
  };
}
const SECRET = 's3cret';
const K = 'a'.repeat(32) + '.jpg';
const env = () => ({ PHOTOS: fakeBucket(), PHOTO_SECRET: SECRET });
const call = (e: ReturnType<typeof env>, method: string, path: string, body?: BodyInit, secret: string | null = SECRET) =>
  worker.fetch(new Request(`https://p.example${path}`, { method, body, headers: secret ? { 'X-Photo-Secret': secret } : {} }), e);

test('upload needs the secret; the photo is then public under /p with a 10-minute cache', async () => {
  const e = env();
  assert.equal((await call(e, 'PUT', `/up/${K}`, new Uint8Array([1, 2, 3]), null)).status, 403);
  assert.equal((await call(e, 'PUT', `/up/${K}`, new Uint8Array([1, 2, 3]), 'wrong')).status, 403);
  assert.equal((await call(e, 'PUT', `/up/${K}`, new Uint8Array([1, 2, 3]))).status, 201);
  const r = await call(e, 'GET', `/p/${K}`, undefined, null);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'public, max-age=600');
  assert.equal(r.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
});

test('move to held takes it off the public path (the operator still sees it); move back restores it', async () => {
  const e = env();
  await call(e, 'PUT', `/up/${K}`, new Uint8Array([7]));
  assert.equal((await call(e, 'POST', '/move', JSON.stringify({ keys: [K], to: 'held' }))).status, 200);
  assert.equal((await call(e, 'GET', `/p/${K}`, undefined, null)).status, 404);
  assert.equal((await call(e, 'GET', `/held/${K}`, undefined, null)).status, 403);
  assert.equal((await call(e, 'GET', `/held/${K}`)).status, 200);
  assert.equal((await call(e, 'GET', `/held/${K}`)).headers.get('Cache-Control'), 'no-store');
  await call(e, 'POST', '/move', JSON.stringify({ keys: [K], to: 'p' }));
  assert.equal((await call(e, 'GET', `/p/${K}`, undefined, null)).status, 200);
  assert.deepEqual(e.PHOTOS.keys(), [`p/${K}`]);
});

test('delete removes it from both paths; bad keys, big photos and an unset secret are refused', async () => {
  const e = env();
  await call(e, 'PUT', `/up/${K}`, new Uint8Array([7]));
  await call(e, 'POST', '/move', JSON.stringify({ keys: [K], to: 'held' }));
  assert.equal((await call(e, 'POST', '/delete', JSON.stringify({ keys: [K] }))).status, 200);
  assert.deepEqual(e.PHOTOS.keys(), []);
  assert.equal((await call(e, 'GET', '/p/../x.jpg', undefined, null)).status, 404);
  assert.equal((await call(e, 'PUT', '/up/x.jpg', new Uint8Array([1]))).status, 400);
  assert.equal((await call(e, 'PUT', `/up/${K}`, new Uint8Array(700 * 1024))).status, 413);
  assert.equal((await call(e, 'POST', '/move', JSON.stringify({ keys: ['../a'], to: 'held' }))).status, 400);
  assert.equal((await call({ ...env(), PHOTO_SECRET: '' }, 'PUT', `/up/${K}`, new Uint8Array([1]), '')).status, 403);
});
