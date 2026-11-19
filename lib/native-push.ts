// Push in the Android app: FCM instead of web push (WebViews have no Push API). Sound comes from the channel, fixed at creation.

// To change the sound, ship a new file AND a new channel id (tayou_alert_2): Android never changes an existing channel's sound.
const CHANNEL = { id: 'tayou_alert', name: '버스·지하철 알림', importance: 5 as const, sound: 'tayou_chime.wav', vibration: true, visibility: 1 as const };

const plugin = () => import('@capacitor/push-notifications').then(m => m.PushNotifications);

const saveToken = (fcmToken: string, only = false) =>
  fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fcmToken, only }) });

/** 'on' = permission granted (the token is re-saved on every app start); 'denied' = blocked in Android settings. */
export async function nativePushState(): Promise<'on' | 'off' | 'denied'> {
  const p = await (await plugin()).checkPermissions();
  return p.receive === 'granted' ? 'on' : p.receive === 'denied' ? 'denied' : 'off';
}

/** Onboarding (maybe before login): the channel and the OS permission only; the token is saved once logged in. */
export async function askNativePushPermission(): Promise<void> {
  const P = await plugin();
  await P.createChannel(CHANNEL);
  const perm = await P.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') await P.requestPermissions();
}

/** Creates the channel, asks permission (Android 13+), registers with FCM and saves the token for the logged-in user. */
export async function enableNativePush(): Promise<boolean> {
  const P = await plugin();
  await P.createChannel(CHANNEL);
  let perm = await P.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await P.requestPermissions();
  if (perm.receive !== 'granted') return false;
  const token = await new Promise<string>((resolve, reject) => {
    P.addListener('registration', t => resolve(t.value));
    P.addListener('registrationError', e => reject(new Error(e.error)));
    P.register().catch(reject);
  });
  const r = await saveToken(token);
  return r.ok;
}

/** Forgets this install: server row + FCM registration. */
export async function disableNativePush(): Promise<void> {
  const P = await plugin();
  const token = await new Promise<string | null>(resolve => {
    P.addListener('registration', t => resolve(t.value));
    P.register().catch(() => resolve(null));
  });
  if (token) await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: token }) }).catch(() => null);
  await P.unregister().catch(() => {});
}

/** Tapping a notification opens its page in the app (also when the tap launched the app). */
export async function onNotificationTap(open: (data: { url?: string; again?: string }) => void): Promise<void> {
  (await plugin()).addListener('pushNotificationActionPerformed', a => open(a.notification.data ?? {}));
}

/** 이 기기만 남기기: re-save this install's token and forget my other devices. */
export async function keepOnlyNativePush(): Promise<boolean> {
  const P = await plugin();
  const token = await new Promise<string | null>(resolve => {
    P.addListener('registration', t => resolve(t.value));
    P.register().catch(() => resolve(null));
  });
  return !!token && (await saveToken(token, true)).ok;
}
