// FCM HTTP v1: alerts to the Android app. The notification channel 'tayou_alert' (created by the app) decides the sound.
import type { PushPayload } from './push.ts';
import type { LivePayload } from './live.ts';
import { googleAccessToken } from './google-auth.ts';

const FIREBASE_PROJECT = 'tayou-60798'; // same as lib/firebase-client.ts (that module is browser-only)
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const ALERT_CHANNEL = 'tayou_alert';

export function fcmMessage(token: string, p: PushPayload) {
  return { message: {
    token,
    notification: { title: p.title, body: p.body },
    data: { url: p.url, again: p.again ? JSON.stringify(p.again) : '' },
    // TTL 10 min like web push: a bus alert is useless later.
    android: { priority: 'high', ttl: '600s',
      notification: { channel_id: ALERT_CHANNEL, sound: 'tayou_chime', tag: p.tag, icon: 'ic_stat_tayou' } },
  } };
}

/** The lock-screen notification (lib/live.ts): data only, so the app (LiveMessagingService) draws it. TTL 2 min: later, its numbers are wrong. */
export function fcmLiveMessage(token: string, p: LivePayload) {
  return { message: { token, data: { type: 'live', payload: JSON.stringify(p) }, android: { priority: 'high', ttl: '120s' } } };
}

/** 'gone' = the app was uninstalled or the token is no longer valid: delete it. The token is never logged. */
export async function sendFcm(saJson: string, token: string, p: PushPayload | LivePayload): Promise<'ok' | 'gone' | 'fail'> {
  try {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${FIREBASE_PROJECT}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await googleAccessToken(saJson, SCOPE)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify('kind' in p ? fcmLiveMessage(token, p) : fcmMessage(token, p)), signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return 'ok';
    const err = await r.json().catch(() => null) as { error?: { status?: string; details?: { errorCode?: string }[] } } | null;
    const code = err?.error?.details?.find(d => d.errorCode)?.errorCode;
    if (r.status === 404 || code === 'UNREGISTERED' || (r.status === 400 && code === 'INVALID_ARGUMENT')) return 'gone';
    console.error('fcm rejected', r.status, err?.error?.status ?? '');
    return 'fail';
  } catch (e) {
    console.error('fcm failed', (e as Error).message);
    return 'fail';
  }
}
