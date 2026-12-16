import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPostForm, uploadAll } from '../lib/post-create.ts';

// A tiny JPEG with an Exif segment: FFD8, APP1 "Exif", SOS, data, FFD9.
const jpg = (extra = 0) => new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, 0xff, 0xda, 0x00, 0x04, 1, 2,
  ...new Array(extra).fill(0x55), 0xff, 0xd9]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const data = { title: '인도 위 불법 주차', category: 'parking' };

function form(photos: Uint8Array[], cookie = 'lang=ko') {
  const f = new FormData();
  f.set('data', JSON.stringify(data));
  photos.forEach((p, i) => { f.set(`photo${i}`, new Blob([p as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), `p${i}.jpg`); f.set(`w${i}`, '1280'); f.set(`h${i}`, '960'); });
  return new Request('https://x/api/community/posts', { method: 'POST', headers: cookie ? { cookie } : {}, body: f });
}

test('readPostForm: multipart with 2 JPEGs → the post data and the photos, Exif gone', async () => {
  const r = await readPostForm(form([jpg(), jpg()]));
  assert.ok(!('error' in r));
  assert.deepEqual(r.body, data);
  assert.equal(r.photos.length, 2);
  assert.ok(!r.photos[0].bytes.some((b, i) => b === 0xff && r.photos[0].bytes[i + 1] === 0xe1));
  assert.deepEqual([r.photos[0].w, r.photos[0].h], [1280, 960]);
});

test('readPostForm: refuses non-JPEGs, a third photo and photos over 600KB', async () => {
  assert.deepEqual(await readPostForm(form([png])), { error: '사진은 JPEG만 올릴 수 있어요.' });
  assert.deepEqual(await readPostForm(form([jpg(), jpg(), jpg()])), { error: '사진은 2장까지 올릴 수 있어요.' });
  assert.deepEqual(await readPostForm(form([jpg(700 * 1024)])), { error: '사진이 너무 커요.' });
});

test('readPostForm: a JSON body still works (no photos); a broken one is refused', async () => {
  const r = await readPostForm(new Request('https://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }));
  assert.ok(!('error' in r) && r.photos.length === 0 && (r.body as typeof data).title === data.title);
  const bad = new FormData();
  bad.set('data', '{nope');
  assert.deepEqual(await readPostForm(new Request('https://x', { method: 'POST', headers: { cookie: 'lang=ko' }, body: bad })), { error: '잘못된 요청이에요.' });
});

test('uploadAll: every photo or none — a failed upload takes the ones already up back down', async () => {
  const photos = [{ bytes: jpg(), w: 1, h: 1 }, { bytes: jpg(), w: 1, h: 1 }];
  const deleted: string[][] = [];
  let n = 0;
  const failSecond = async () => ++n === 1;
  assert.equal(await uploadAll(photos, failSecond, async k => { deleted.push(k); }), null);
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].length, 1);
  const keys = await uploadAll(photos, async () => true, async () => { throw new Error('no delete'); });
  assert.equal(keys?.length, 2);
  assert.deepEqual(await uploadAll([], async () => false, async () => {}), []);
});
