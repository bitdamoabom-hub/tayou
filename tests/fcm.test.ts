import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jwtVerify, importSPKI } from 'jose';
import { fcmMessage, fcmLiveMessage, sendFcm } from '../lib/fcm.ts';
import { serviceAccountAssertion, googleAccessToken } from '../lib/google-auth.ts';
import { toPayload, pushCost, pushAll, pushLive, fcmTokenOf } from '../lib/push.ts';

async function serviceAccount() {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = (der: ArrayBuffer, label: string) => `-----BEGIN ${label}-----\n${Buffer.from(der).toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----\n`;
  return {
    sa: { client_email: 'svc@tayou-60798.iam.gserviceaccount.com', private_key: pem(await crypto.subtle.exportKey('pkcs8', kp.privateKey), 'PRIVATE KEY') },
    publicPem: pem(await crypto.subtle.exportKey('spki', kp.publicKey), 'PUBLIC KEY'),
  };
}

function mockFetch(respond: (url: string) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url: String(url), init }); return respond(String(url)); }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

test('fcmMessage: title, body, url, channel, ttl like web push', () => {
  const m = fcmMessage('tok', toPayload('🚌 502번이 3정거장 전이에요\n수원역', 'https://tayou.co.kr/bus?route=1', 'bus-1')).message;
  assert.equal(m.token, 'tok');
  assert.deepEqual(m.notification, { title: '🚌 502번이 3정거장 전이에요', body: '수원역' });
  assert.equal(m.data.url, 'https://tayou.co.kr/bus?route=1');
  assert.equal(m.data.again, '');
  assert.equal(m.android.notification.channel_id, 'tayou_alert');
  assert.equal(m.android.ttl, '600s');
  assert.equal(m.android.priority, 'high');
  assert.equal(m.android.notification.tag, 'bus-1'); // per alert, so two alerts don't replace each other
});

test('fcmMessage: again goes into data as JSON (FCM data values are strings)', () => {
  const m = fcmMessage('tok', toPayload('a\nb', 'u', 'bus-7', { id: 7, plate: '경기70바1234' })).message;
  assert.deepEqual(JSON.parse(m.data.again), { id: 7, plate: '경기70바1234' });
});

test('serviceAccountAssertion: RS256 JWT for the OAuth token endpoint', async () => {
  const { sa, publicPem } = await serviceAccount();
  const jwt = await serviceAccountAssertion(sa, 'https://www.googleapis.com/auth/firebase.messaging', 1_800_000_000);
  const { payload } = await jwtVerify(jwt, await importSPKI(publicPem, 'RS256'), { currentDate: new Date(1_800_000_100_000) });
  assert.equal(payload.iss, sa.client_email);
  assert.equal(payload.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(payload.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(payload.exp, 1_800_000_000 + 3600);
});

test('googleAccessToken: fetches once, then reuses the cached token', async () => {
  const { sa } = await serviceAccount();
  const m = mockFetch(() => Response.json({ access_token: 'at-1', expires_in: 3599 }));
  try {
    assert.equal(await googleAccessToken(JSON.stringify(sa), 'scope-a'), 'at-1');
    assert.equal(await googleAccessToken(JSON.stringify(sa), 'scope-a'), 'at-1');
    assert.equal(m.calls.length, 1);
    assert.equal(m.calls[0].url, 'https://oauth2.googleapis.com/token');
  } finally { m.restore(); }
});

test('sendFcm maps responses: ok, gone (UNREGISTERED / 404), fail', async () => {
  const { sa } = await serviceAccount();
  const saJson = JSON.stringify({ ...sa, client_email: 'other@x' }); // own cache entry
  const p = toPayload('a\nb', 'u', 't');
  const run = async (send: Response) => {
    const m = mockFetch(url => url.includes('oauth2') ? Response.json({ access_token: 'at', expires_in: 3599 }) : send);
    try { return { r: await sendFcm(saJson, 'tok', p), calls: m.calls }; } finally { m.restore(); }
  };
  const ok = await run(Response.json({ name: 'projects/x/messages/1' }));
  assert.equal(ok.r, 'ok');
  const send = ok.calls.find(c => c.url.includes('fcm.googleapis.com'))!;
  assert.equal(send.url, 'https://fcm.googleapis.com/v1/projects/tayou-60798/messages:send');
  assert.equal(new Headers(send.init.headers).get('authorization'), 'Bearer at');
  assert.equal((await run(Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }))).r, 'gone');
  assert.equal((await run(Response.json({ error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'INVALID_ARGUMENT' }] } }, { status: 400 }))).r, 'gone');
  assert.equal((await run(new Response('busy', { status: 503 }))).r, 'fail');
});

test('pushCost: one per device + a possible delete, + one token fetch when any device is FCM', () => {
  assert.equal(pushCost([{ kind: 'web' }, { kind: 'web' }]), 3);
  assert.equal(pushCost([{ kind: 'web' }, { kind: 'fcm' }]), 4);
  assert.equal(pushCost([]), 1);
  assert.equal(pushCost([{ kind: 'web' }, { kind: 'fcm' }], true), 5); // a ring may fall back to the alert push per app device
});

test('fcmLiveMessage: data only (the app draws it), payload as a JSON string, high priority, 2-minute TTL', () => {
  const p = { type: 'live' as const, kind: 'end' as const, at: 5 };
  const m = fcmLiveMessage('tok', p).message;
  assert.equal(m.token, 'tok');
  assert.equal('notification' in m, false);
  assert.equal('notification' in m.android, false);
  assert.equal(m.data.type, 'live');
  assert.equal(typeof m.data.payload, 'string');
  assert.deepEqual(JSON.parse(m.data.payload), p);
  assert.equal(m.android.ttl, '120s');
  assert.equal(m.android.priority, 'high');
});

test('pushAll with a live ring: app devices get live, web keeps its push; a failed live falls back to the alert push', async () => {
  const { sa } = await serviceAccount();
  const saJson = JSON.stringify({ ...sa, client_email: 'ring@x' });
  const ring = { type: 'live' as const, kind: 'wait' as const, at: 1, items: [], ring: { message: 'm' } };
  const subs = [{ endpoint: 'tok', p256dh: null, auth: null, kind: 'fcm' as const }];
  const sql = (async () => []) as any;
  const run = async (live: Response) => {
    const sent: any[] = [];
    const m = mockFetch(() => new Response(null)); // replaced below; restore() puts the real fetch back
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (String(url).includes('oauth2')) return Response.json({ access_token: 'at', expires_in: 3599 });
      const body = JSON.parse(String(init.body)).message;
      sent.push(body);
      return body.data.payload ? live : Response.json({ name: 'x' });
    }) as typeof fetch;
    try { return { ok: await pushAll(sql, '', '', subs, toPayload('a\nb', 'u', 't'), saJson, ring), sent }; } finally { m.restore(); }
  };
  const good = await run(Response.json({ name: 'x' }));
  assert.equal(good.ok, true);
  assert.equal(good.sent.length, 1);
  assert.equal(JSON.parse(good.sent[0].data.payload).ring.message, 'm');
  const bad = await run(new Response('busy', { status: 503 }));
  assert.equal(bad.ok, true);
  assert.equal(bad.sent.length, 2);
  assert.deepEqual(bad.sent[1].notification, { title: 'a', body: 'b' });
});

test('pushLive: app devices only', async () => {
  const { sa } = await serviceAccount();
  const saJson = JSON.stringify({ ...sa, client_email: 'live@x' });
  const m = mockFetch(url => url.includes('oauth2') ? Response.json({ access_token: 'at', expires_in: 3599 }) : Response.json({ name: 'x' }));
  try {
    const subs = [{ endpoint: 'https://web.push/1', p256dh: 'k', auth: 'a', kind: 'web' as const }, { endpoint: 'tok', p256dh: null, auth: null, kind: 'fcm' as const }];
    assert.equal(await pushLive((async () => []) as any, saJson, subs, { type: 'live', kind: 'end', at: 1 }), true);
    assert.deepEqual(m.calls.filter(c => !c.url.includes('oauth2')).map(c => c.url), ['https://fcm.googleapis.com/v1/projects/tayou-60798/messages:send']);
  } finally { m.restore(); }
});

test('fcmTokenOf: accepts FCM registration tokens only', () => {
  const tok = 'dGVzdA:APA91b' + 'x'.repeat(140);
  assert.equal(fcmTokenOf({ fcmToken: tok }), tok);
  assert.equal(fcmTokenOf({ fcmToken: 'short' }), null);
  assert.equal(fcmTokenOf({ fcmToken: 'has space ' + 'x'.repeat(30) }), null);
  assert.equal(fcmTokenOf({ fcmToken: 'x'.repeat(4097) }), null);
  assert.equal(fcmTokenOf({ endpoint: 'https://push' }), null);
  assert.equal(fcmTokenOf(null), null);
});
