'use client';
// This device's push: state (web push or the Android app's FCM), turning it on and off, and "이 기기만 남기기" when several devices get
// my alerts. Shared by PushButton (alert forms) and the 내 정보 PushCard.
import { useEffect, useState } from 'react';
import { isNativeApp } from '@/lib/native.ts';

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

const save = (sub: PushSubscription, only = false) =>
  fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sub.toJSON(), only }) });

/** devices: also count the devices getting my alerts (for 이 기기만 남기기). say: where messages go (else msg). */
export function usePush({ onMessage, devices: wantDevices = false }: { onMessage?: (m: string) => void; devices?: boolean } = {}) {
  const [state, setState] = useState<PushState>('loading');
  const [ownMsg, setOwnMsg] = useState<string | null>(null);
  const [devices, setDevices] = useState(0); // devices getting my alerts: more than one = each alert rings on each
  const say = onMessage ?? setOwnMsg;
  useEffect(() => {
    if (state === 'on' && wantDevices) fetch('/api/push/subscribe').then(r => (r.ok ? r.json() : null)).then(d => setDevices(d?.count ?? 0), () => {});
  }, [state, wantDevices]);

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
        // The browser keeps its subscription across logins and account deletions, the server may not: re-save it for this user.
        if (sub) save(sub).catch(() => null);
        setState(sub ? 'on' : 'off');
      }, () => setState('off'));
  }, []);

  async function enable() {
    if (isNativeApp()) {
      const ok = await import('@/lib/native-push.ts').then(p => p.enableNativePush()).catch(e => { console.error('native push', e); return false; });
      if (ok) { setState('on'); say('휴대폰 알림을 켰어요.'); }
      else { setState(await import('@/lib/native-push.ts').then(p => p.nativePushState()).catch(() => 'off' as const)); say('휴대폰 알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요.'); }
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      if (await Notification.requestPermission() !== 'granted') return setState(detect());
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
      const r = await save(sub);
      if (!r.ok) throw new Error(String(r.status));
      setState('on');
      say('휴대폰 알림을 켰어요.');
    } catch (e) {
      console.error('push subscribe failed', e);
      say('휴대폰 알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
  }

  async function keepOnly() {
    if (!confirm(`알림 받는 곳이 ${devices}곳이에요. 이 기기만 남기고 다른 곳은 알림을 끌까요?`)) return;
    const ok = isNativeApp()
      ? await import('@/lib/native-push.ts').then(p => p.keepOnlyNativePush()).catch(() => false)
      : await navigator.serviceWorker.getRegistration('/').then(r => r?.pushManager.getSubscription())
        .then(async sub => !!sub && (await save(sub, true)).ok).catch(() => false);
    if (ok) { setDevices(1); say('이 기기만 남겼어요. 이제 알림이 한 번만 와요.'); }
    else say('정리하지 못했어요. 잠시 후 다시 시도해 주세요.');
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

  return { state, devices, msg: ownMsg, enable, disable, keepOnly };
}
