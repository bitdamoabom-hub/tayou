import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, decrypt } from '../lib/crypto.ts';

const key = Buffer.alloc(32, 7).toString('base64');

test('encrypt/decrypt round trip, random IV each time', async () => {
  const a = await encrypt('kakao-refresh-token', key);
  const b = await encrypt('kakao-refresh-token', key);
  assert.notEqual(a, b);
  assert.equal(await decrypt(a, key), 'kakao-refresh-token');
});

test('decrypt rejects tampered data and wrong key', async () => {
  const enc = await encrypt('secret', key);
  const tampered = enc.slice(0, -2) + (enc.at(-2) === 'A' ? 'B' : 'A') + enc.at(-1);
  await assert.rejects(decrypt(tampered, key));
  await assert.rejects(decrypt(enc, Buffer.alloc(32, 8).toString('base64')));
});
