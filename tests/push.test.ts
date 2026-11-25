import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPayload, sendPush, pushAll, pushEndpointOk } from '../lib/push.ts';

const b64u = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('base64url');

async function keys() {
  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey));
  const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  return { jwk, vapid, ua, auth, uaPub, sub: (endpoint: string) => ({ endpoint, p256dh: b64u(uaPub), auth: b64u(auth) }) };
}

const hkdf = async (salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, len: number) => new Uint8Array(await crypto.subtle.deriveBits(
  { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
const cat = (...a: Uint8Array<ArrayBuffer>[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const te = (s: string) => new TextEncoder().encode(s);

/** Browser side of RFC 8291 (aes128gcm), written independently from lib/push.ts. */
async function decrypt(body: Uint8Array, k: Awaited<ReturnType<typeof keys>>) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
  const idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, k.ua.privateKey, 256));
  const ikm = await hkdf(k.auth, ecdh, cat(te('WebPush: info\0'), k.uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, te('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ct));
  assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
  return { rs, json: JSON.parse(new TextDecoder().decode(plain.slice(0, -1))) };
}

function mockFetch(statusFor: (url: string) => number) {
  const calls: { url: string; init: RequestInit }[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(null, { status: statusFor(String(url)) });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

test('toPayload: first line is the title, the rest is the body', () => {
  assert.deepEqual(toPayload('🚌 502번이 3정거장 전이에요\n수원역', 'https://x.app/alerts', 'bus-1'),
    { title: '🚌 502번이 3정거장 전이에요', body: '수원역', url: 'https://x.app/alerts', tag: 'bus-1' });
  assert.deepEqual(toPayload('한 줄', 'u', 't'), { title: '한 줄', body: '', url: 'u', tag: 't' });
});

test('sendPush encrypts with aes128gcm (RFC 8291) and signs VAPID (RFC 8292)', async () => {
  const k = await keys();
  const m = mockFetch(() => 201);
  try {
    const p = toPayload('🚌 502번이 3정거장 전이에요\n수원역', 'https://x.app/alerts', 'bus-1');
    assert.equal(await sendPush(k.jwk, k.sub('https://push.test/abc'), p, 'https://x.app'), 'ok');
    const { url, init } = m.calls[0];
    assert.equal(url, 'https://push.test/abc');
    const h = new Headers(init.headers);
    assert.equal(h.get('content-encoding'), 'aes128gcm');
    assert.equal(h.get('urgency'), 'high');
    assert.equal(h.get('ttl'), '600');
    const { rs, json } = await decrypt(new Uint8Array(init.body as ArrayBuffer), k);
    assert.equal(rs, 4096);
    assert.deepEqual(json, p);
    // Authorization: vapid t=<ES256 JWT>, k=<raw public key>
    const [, jwt, pub] = h.get('authorization')!.match(/^vapid t=([^,]+), k=(.+)$/)!;
    const [hd, pl, sig] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(pl, 'base64url').toString());
    assert.equal(claims.aud, 'https://push.test');
    assert.equal(claims.sub, 'https://x.app');
    assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 86400);
    assert.equal(pub, b64u(await crypto.subtle.exportKey('raw', k.vapid.publicKey)));
    assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.vapid.publicKey, Buffer.from(sig, 'base64url'), te(`${hd}.${pl}`)));
  } finally { m.restore(); }
});

test('sendPush maps status codes', async () => {
  const { jwk, sub } = await keys();
  const m = mockFetch(u => (u.endsWith('/gone') ? 410 : u.endsWith('/nf') ? 404 : u.endsWith('/err') ? 500 : 201));
  try {
    const p = toPayload('a\nb', 'https://x.app', 't');
    assert.equal(await sendPush(jwk, sub('https://push.test/ok'), p, 'https://x.app'), 'ok');
    assert.equal(await sendPush(jwk, sub('https://push.test/gone'), p, 'https://x.app'), 'gone');
    assert.equal(await sendPush(jwk, sub('https://push.test/nf'), p, 'https://x.app'), 'gone');
    assert.equal(await sendPush(jwk, sub('https://push.test/err'), p, 'https://x.app'), 'fail');
    assert.equal(m.calls[0].init.method, 'POST');
  } finally { m.restore(); }
});

test('sendPush returns fail (not throw) for a broken subscription', async () => {
  const { jwk } = await keys();
  const m = mockFetch(() => 201);
  try {
    assert.equal(await sendPush(jwk, { endpoint: 'https://push.test/x', p256dh: 'bad', auth: 'bad' }, toPayload('a', 'u', 't'), 'https://x.app'), 'fail');
  } finally { m.restore(); }
});

test('pushAll: true if any device got it, deletes gone subscriptions', async () => {
  const { jwk, sub } = await keys();
  const m = mockFetch(u => (u.endsWith('/gone') ? 410 : 201));
  const deleted: unknown[] = [];
  const sql = ((_s: TemplateStringsArray, ...v: unknown[]) => { deleted.push(v[0]); return Promise.resolve([]); }) as any;
  try {
    assert.equal(await pushAll(sql, jwk, 'https://x.app', [sub('https://push.test/ok'), sub('https://push.test/gone')], toPayload('a', 'u', 't')), true);
    assert.deepEqual(deleted, [['https://push.test/gone']]);
    deleted.length = 0;
    assert.equal(await pushAll(sql, jwk, 'https://x.app', [sub('https://push.test/gone')], toPayload('a', 'u', 't')), false);
    assert.equal(await pushAll(sql, jwk, 'https://x.app', [], toPayload('a', 'u', 't')), false);
  } finally { m.restore(); }
});

test('pushEndpointOk: only browser push services (Chrome/Samsung FCM, Safari, Firefox, Edge)', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc:APA91b', 'https://web.push.apple.com/QK3x', 'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=AQE', 'https://android.googleapis.com/gcm/send/abc']) assert.equal(pushEndpointOk(ok), true, ok);
  for (const bad of ['https://example.com/hook', 'https://fcm.googleapis.com.evil.com/x', 'https://evilfcm.googleapis.com/x', 'http://fcm.googleapis.com/fcm/send/a',
    'https://notify.windows.com.evil.com/', 'https://user@evil.com@web.push.apple.com/', 'https://127.0.0.1/', 'not a url', '']) assert.equal(pushEndpointOk(bad), false, bad);
});
