'use client';
// This device's push: state (web push or the Android app's FCM), turning it on and off. Shared by PushButton (alert forms),
// the 알림 tab BoardBar and the 내 정보 PushCard. Alerts go only to the device last used: NativeBridge re-saves it on open.
import { useEffect, useState } from 'react';
import { isNativeApp } from '@/lib/native.ts';
import { track } from '@/lib/track.ts';
import { useT } from '@/lib/i18n/client.tsx';

export type PushState = 'loading' | 'unsupported' | 'ios-home' | 'denied' | 'off' | 'on';

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

function detect(): PushState {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return ios && !standalone ? 'ios-home' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'off';
}

/** Saves this browser for my alerts; the server then forgets my other devices. */
export const savePush = (sub: PushSubscription) =>
  fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });

/** say: where messages go (else msg). */
export function usePush({ onMessage }: { onMessage?: (m: string) => void } = {}) {
  const t = useT();
  const [state, setState] = useState<PushState>('loading');
  const [ownMsg, setOwnMsg] = useState<string | null>(null);
  const say = onMessage ?? setOwnMsg;

  useEffect(() => {
    if (isNativeApp()) { // Android app: FCM (NativeBridge re-saves the token on start)
      import('@/lib/native-push.ts').then(p => p.nativePushState()).then(setState, () => setState('off'));
      return;
    }
    const s = detect();
    if (s !== 'off') return setState(s);
    navigator.serviceWorker.getRegistration('/').then(r => r?.pushManager.getSubscription())
      .then(sub => {
        // Permission already granted (onboarding asks before login): save this device's subscription without another tap.
        if (!sub && Notification.permission === 'granted') return enable();
        setState(sub ? 'on' : 'off'); // re-saving an existing one is NativeBridge's job (every open)
      }, () => setState('off'));
  }, []);

  async function enable(): Promise<boolean> {
    if (isNativeApp()) {
      const ok = await import('@/lib/native-push.ts').then(p => p.enableNativePush(t)).catch(e => { console.error('native push', e); return false; });
      if (ok) { track('push_enable', { app: 'android' }); setState('on'); say(t('push.enabled')); return true; }
      setState(await import('@/lib/native-push.ts').then(p => p.nativePushState()).catch(() => 'off' as const));
      say(t('push.enableFail'));
      return false;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      if (await Notification.requestPermission() !== 'granted') { setState(detect()); return false; }
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
      const r = await savePush(sub);
      if (!r.ok) throw new Error(String(r.status));
      track('push_enable', { app: 'web' });
      setState('on');
      say(t('push.enabled'));
      return true;
    } catch (e) {
      console.error('push subscribe failed', e);
      say(t('push.enableFail'));
      return false;
    }
  }

  async function disable() {
    if (isNativeApp()) {
      await import('@/lib/native-push.ts').then(p => p.disableNativePush()).catch(() => null);
      return setState('off');
    }
    const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
      await sub.unsubscribe().catch(() => null);
    }
    setState('off');
  }

  return { state, msg: ownMsg, enable, disable };
}
