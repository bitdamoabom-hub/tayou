'use client';
// Renders nothing. Browsers: re-save this device's push on open and when it comes back to the front, so alerts go to the device
// in use (the server forgets my others). Android app: re-saves the FCM token, opens tapped notifications, restores Play
// subscriptions and shows the AdMob banner to free users.
import { useEffect, useState } from 'react';
import { usePath } from '@/lib/i18n/client.tsx';
import { isNativeApp, tapUrl } from '@/lib/native.ts';
import { shouldShowAd } from '@/lib/native-ads.ts';
import { useFavorites } from '@/lib/favorites.ts';
import { useSubwayFavorites } from '@/lib/subway-favorites.ts';
import { loadAlerts, loadSubwayAlerts } from '@/lib/alerts-client.ts';
import { myRoutines } from '@/lib/routine.ts';
import { widgetFavorites, widgetSlots } from '@/lib/widget-slots.ts';
import { syncWidget } from '@/lib/native-widget.ts';
import { plansOn } from '@/lib/plan.ts';
import { tapHaptic } from '@/lib/haptics.ts';
import { savePush } from './usePush.ts';

type Plan = 'free' | 'paid' | null;

export default function NativeBridge() {
  const path = usePath();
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

  // Edge-to-edge app: once the screen scrolls, a frosted band keeps the status bar readable over the content (.status-glass).
  useEffect(() => {
    const el = document.querySelector('.screen');
    if (!el || !isNativeApp()) return;
    const on = () => document.documentElement.classList.toggle('scrolled', el.scrollTop > 8);
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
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

  // App: a light haptic on every button / link / card tap (the visual press is CSS, see "press feedback" in globals.css).
  useEffect(() => {
    if (!isNativeApp()) return;
    const on = (e: MouseEvent) => { if ((e.target as Element).closest?.('button:not(:disabled), a[href], [role="button"]')) tapHaptic(); };
    addEventListener('click', on, true);
    return () => removeEventListener('click', on, true);
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    const ads = import('@/lib/native-ads.ts');
    if (shouldShowAd(true, plan) && path !== '/login') ads.then(a => a.showBanner()).catch(e => console.error('ad', e));
    else ads.then(a => a.hideBanner()).catch(() => {});
  }, [plan, path]);

  return isNativeApp() ? <WidgetSyncer plan={plan} /> : null;
}

// Only inside the app: the favorite stores (2 GETs) are subscribed here and nowhere in a plain browser page.
function WidgetSyncer({ plan }: { plan: Plan }) {
  const busFavs = useFavorites(), subFavs = useSubwayFavorites();
  // Widgets set to 자동 read this: write it once the favorites are in and whenever the page goes to the background. Alerts and
  // routines are read when it is written (one GET each), not polled. Logged out: the favorites lists are empty, so it is too.
  useEffect(() => {
    if (!isNativeApp() || !busFavs || !subFavs || !plan) return; // plan unknown yet: a paid user must never be written as free
    const sync = async () => {
      const [alerts, subAlerts, routines] = await Promise.all([loadAlerts().catch(() => []), loadSubwayAlerts().catch(() => []), myRoutines(Date.now() + 61_000)]);
      const now = new Date(), favs = { bus: busFavs, subway: subFavs }, { slots, fallback } = widgetSlots(favs, alerts, subAlerts, routines, now);
      await syncWidget({ favorites: widgetFavorites(favs, alerts, subAlerts), slots, fallback, plan, plansOn: plansOn(), savedAt: now.toISOString() });
    };
    const onHide = () => { if (document.visibilityState === 'hidden') sync().catch(() => {}); };
    sync().catch(() => {});
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [busFavs, subFavs, plan]);

  return null;
}
