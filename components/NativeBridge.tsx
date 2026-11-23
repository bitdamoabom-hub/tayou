'use client';
// Renders nothing. Browsers: re-save this device's push on open and when it comes back to the front, so alerts go to the device
// in use (the server forgets my others). Android app: re-saves the FCM token, opens tapped notifications, restores Play
// subscriptions and shows the AdMob banner to free users.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { isNativeApp, tapUrl } from '@/lib/native.ts';
import { shouldShowAd } from '@/lib/native-ads.ts';
import { savePush } from './usePush.ts';

type Plan = 'free' | 'paid' | null;

export default function NativeBridge() {
  const path = usePathname();
  const [plan, setPlan] = useState<Plan>(null);

  useEffect(() => {
    if (isNativeApp()) return;
    let last = 0;
    const claim = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return; // one save a minute at most
      last = Date.now();
      Promise.resolve(navigator.serviceWorker?.getRegistration('/')).then(r => r?.pushManager?.getSubscription())
        .then(sub => sub && savePush(sub)).catch(() => {}); // logged out → 401, nothing saved
    };
    claim();
    document.addEventListener('visibilitychange', claim);
    return () => document.removeEventListener('visibilitychange', claim);
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    // shortcut: the app re-saves on start only, not on resume; add Capacitor's App 'resume' when the Android app launches
    import('@/lib/native-push.ts').then(async p => {
      await p.onNotificationTap(d => location.assign(tapUrl(d, location.origin)));
      if (await p.nativePushState() === 'on') await p.enableNativePush(); // the FCM token can change; the server may have dropped it
    }).catch(e => console.error('native push', e));
    fetch('/api/me').then(async r => {
      if (!r.ok) return; // unknown plan → no ad
      const user = (await r.json()).user;
      setPlan(user?.plan ?? 'free'); // logged out = free
      if (user) await import('@/lib/native-billing.ts').then(b => b.restorePurchases());
    }).catch(e => console.error('native start', e));
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    const ads = import('@/lib/native-ads.ts');
    if (shouldShowAd(true, plan) && path !== '/login') ads.then(a => a.showBanner()).catch(e => console.error('ad', e));
    else ads.then(a => a.hideBanner()).catch(() => {});
  }, [plan, path]);

  return null;
}
