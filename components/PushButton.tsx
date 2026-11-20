'use client';
import { useEffect, useState } from 'react';
import { isNativeApp } from '@/lib/native.ts';
import { Bell } from 'lucide-react';

type State = 'loading' | 'unsupported' | 'ios-home' | 'denied' | 'off' | 'on';

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

function detect(): State {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return ios && !standalone ? 'ios-home' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'off';
}

const save = (sub: PushSubscription, only = false) =>
  fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sub.toJSON(), only }) });

/** "휴대폰 알림 켜기": registers the service worker and saves this device's push subscription.
 * quiet (alert forms): renders nothing once push is on, and shows its own messages. */
export default function PushButton({ onMessage, quiet = false }: { onMessage?: (m: string) => void; quiet?: boolean }) {
  const [state, setState] = useState<State>('loading');
  const [ownMsg, setOwnMsg] = useState<string | null>(null);
  const [devices, setDevices] = useState(0); // devices getting my alerts: more than one = each alert rings on each
  const say = onMessage ?? setOwnMsg;
  useEffect(() => {
    if (state === 'on' && !quiet) fetch('/api/push/subscribe').then(r => (r.ok ? r.json() : null)).then(d => setDevices(d?.count ?? 0), () => {});
  }, [state, quiet]);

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

  if (state === 'loading') return null;
  if (quiet && state === 'on') return ownMsg ? <p className="muted">{ownMsg}</p> : null;
  if (state === 'ios-home') return (
    <div className="banner">아이폰은 Safari 아래 <b>공유 버튼 → 홈 화면에 추가</b>로 앱을 설치한 뒤, 설치된 앱에서 휴대폰 알림을 켤 수 있어요. (iOS 16.4 이상)</div>
  );
  if (state === 'unsupported') return <div className="banner">이 브라우저는 휴대폰 알림을 지원하지 않아요. 크롬이나 사파리로 열어 주세요.</div>;
  if (state === 'denied') return isNativeApp()
    ? <div className="banner">알림이 차단되어 있어요. 휴대폰 <b>설정 → 앱 → 타유 → 알림</b>에서 허용해 주세요.</div>
    : <div className="banner">알림이 차단되어 있어요. 브라우저 설정에서 이 사이트의 <b>알림 허용</b>을 켜 주세요.</div>;
  if (state === 'on') return (
    <>
      <button className="btn ghost block" onClick={disable}><Bell size={16} aria-hidden /> 휴대폰 알림 켜짐 (끄기)</button>
      {devices > 1 && (
        <div className="banner" style={{ margin: 0 }}>
          알림 받는 곳이 <b>{devices}곳</b>이에요. 같은 알림이 여러 번 온다면{' '}
          <button className="link-btn" style={{ padding: 0, fontWeight: 700 }} onClick={keepOnly}>이 기기만 남기기 ›</button>
        </div>
      )}
      {ownMsg && <p className="muted">{ownMsg}</p>}
    </>
  );
  return (
    <>
      {quiet && <div className="banner">휴대폰 알림이 꺼져 있어서 알림이 오지 않아요. 아래 버튼으로 켜 주세요.</div>}
      {ownMsg && <p className="muted">{ownMsg}</p>}
      <button className="btn block" onClick={enable}><Bell size={16} aria-hidden /> 휴대폰 알림 켜기</button>
    </>
  );
}
