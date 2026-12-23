// Web push: payload encryption (RFC 8291, aes128gcm) + VAPID (RFC 8292). WebCrypto + jose only, so it runs in Next.js and the Worker.
import { SignJWT, importJWK } from 'jose';
import { sendFcm } from './fcm.ts';
import type { LivePayload } from './live.ts';

// kind 'fcm' = the Android app: endpoint holds the FCM token and p256dh/auth are null.
export type PushSub = { endpoint: string; p256dh: string | null; auth: string | null; kind?: 'web' | 'fcm' };
/** tag: notifications with the same tag replace each other on the phone. One per alert (bus-12, subway-3, notice-<id>) so
 *  different alerts never wipe each other; 'ride' is shared so a newer 하차 message replaces the older one. */
export type PushPayload = { title: string; body: string; url: string; tag: string; again?: { id: number; plate: string | null };
  shift?: number }; // a regular subway alert's id: offer 5분 일찍 / 5분 늦게 (web push; public/sw.js)
type Bytes = Uint8Array<ArrayBuffer>;
type Sql = (s: TemplateStringsArray, ...v: any[]) => Promise<unknown>;

const te = (s: string) => new TextEncoder().encode(s);
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const toB64u = (b: Bytes) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cat = (...a: Bytes[]): Bytes => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) { out.set(x, i); i += x.length; }
  return out;
};
const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, len: number) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info },
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));

/** One aes128gcm record: salt(16) | rs(4) | idlen(1) | our public key(65) | ciphertext. */
async function encrypt(sub: PushSub, plaintext: Bytes): Promise<Bytes> {
  const uaPub = fromB64u(sub.p256dh!), auth = fromB64u(sub.auth!); // web subscriptions always have keys
  if (uaPub.length !== 65 || auth.length !== 16) throw new Error('bad subscription keys');
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, cat(te('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(plaintext, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return cat(header, asPub, ct);
}

async function vapidAuth(privateJWK: string, endpoint: string, contact: string): Promise<string> {
  const jwk = JSON.parse(privateJWK);
  const jwt = await new SignJWT({ sub: contact }).setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
    .setAudience(new URL(endpoint).origin).setExpirationTime('12h').sign(await importJWK(jwk, 'ES256'));
  return `vapid t=${jwt}, k=${toB64u(cat(new Uint8Array([4]), fromB64u(jwk.x), fromB64u(jwk.y)))}`;
}

/** Alert message → notification: first line is the title, the rest the body. again = offer "놓쳤어요, 다음 차도 알려줘". */
export function toPayload(message: string, url: string, tag: string, again?: { id: number; plate: string | null }): PushPayload {
  const [title, ...rest] = message.split('\n');
  return { title, body: rest.join('\n'), url, tag, ...(again && { again }) };
}

/** 'gone' = the browser dropped this subscription (404/410): delete it. */
export async function sendPush(privateJWK: string, sub: PushSub, payload: PushPayload, contact: string): Promise<'ok' | 'gone' | 'fail'> {
  try {
    const body = await encrypt(sub, te(JSON.stringify(payload)));
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      // TTL 10 min: a bus alert is useless later. Urgency high so phones deliver it right away.
      headers: { Authorization: await vapidAuth(privateJWK, sub.endpoint, contact), 'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream', TTL: '600', Urgency: 'high' },
      body, signal: AbortSignal.timeout(8000),
    });
    if (r.status === 404 || r.status === 410) return 'gone';
    if (r.ok) return 'ok';
    console.error('push rejected', r.status, new URL(sub.endpoint).host, (await r.text().catch(() => '')).slice(0, 200));
    return 'fail';
  } catch (e) {
    console.error('push failed', (e as Error).message);
    return 'fail';
  }
}

/** Subrequests pushAll may use: one per device + a possible delete of dead ones + an OAuth token fetch when a device is FCM.
 *  live: a ring may fall back to the alert push, one more per FCM device. */
export const pushCost = (subs: { kind?: string }[], live = false) => {
  const fcm = subs.filter(s => s.kind === 'fcm').length;
  return subs.length + 1 + (fcm ? 1 : 0) + (live ? fcm : 0);
};

/** Sends to every device of a user (web push, or FCM for the Android app when fcmServiceAccount is set). true if at least one got it.
 *  live (a ring): the app's devices get it instead of the alert push, and the alert push when it fails, so the alert isn't lost. */
export async function pushAll(sql: Sql, privateJWK: string, contact: string, subs: PushSub[], payload: PushPayload, fcmServiceAccount?: string,
  live?: LivePayload): Promise<boolean> {
  const fcm = async (token: string) => {
    if (!fcmServiceAccount) return 'fail' as const;
    const r = live ? await sendFcm(fcmServiceAccount, token, live) : 'fail';
    return r === 'fail' ? sendFcm(fcmServiceAccount, token, payload) : r;
  };
  const res = await Promise.all(subs.map(s => s.kind === 'fcm' ? fcm(s.endpoint) : sendPush(privateJWK, s, payload, contact)));
  return dropGone(sql, subs, res);
}

/** The lock-screen notification to the app's devices only (costs pushCost of those). true if at least one got it. */
export async function pushLive(sql: Sql, fcmServiceAccount: string, subs: PushSub[], p: LivePayload): Promise<boolean> {
  const app = subs.filter(s => s.kind === 'fcm');
  return dropGone(sql, app, await Promise.all(app.map(s => sendFcm(fcmServiceAccount, s.endpoint, p))));
}

async function dropGone(sql: Sql, subs: PushSub[], res: ('ok' | 'gone' | 'fail')[]): Promise<boolean> {
  const gone = subs.filter((_, i) => res[i] === 'gone').map(s => s.endpoint);
  // The pushes are out: a failed clean-up must not make the caller think they weren't (it runs again with the next push).
  if (gone.length) await sql`delete from push_subscriptions where endpoint = any(${gone}::text[])`.catch(e => console.error('gone subscription not deleted', (e as Error).message));
  return res.includes('ok');
}

/** { fcmToken } from the Android app → the token, or null. FCM tokens are ~150+ chars of [A-Za-z0-9_:-]. */
/** Browsers only hand out these push services' addresses (Chrome/Samsung/Opera FCM, Safari, Firefox, Edge WNS): anything else would
 *  make our server POST to a host a user picked. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'web.push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'];
export function pushEndpointOk(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port
    && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith(`.${h}`));
}

export function fcmTokenOf(b: unknown): string | null {
  const t = (b as { fcmToken?: unknown } | null)?.fcmToken;
  return typeof t === 'string' && /^[A-Za-z0-9_:-]{20,4096}$/.test(t) ? t : null;
}
