'use client';
// The first open of an iPhone home-screen app: allow notifications (push works only there). How to use the app: 사용법 (Guide.tsx).
import { useEffect, useState } from 'react';
import { isIos } from '@/lib/ios.ts';
import { firstRun } from '@/lib/prefs.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

/** '1' = has been here. */
export const ONBOARDED_KEY = 'tayou.onboarded';

const SETTLE_MS = 1000;
const iosApp = () => isIos() && (matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true);
const done = () => { try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch { /* private mode: shows again next visit */ } };

export default function Onboarding() {
  const t = useT();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(ONBOARDED_KEY);
      if (firstRun(saved, iosApp())) return setOpen(true);
      if (saved) return;
      // After this visit's IosGeoTip and HandleSheet have looked: they start from the next one.
      const id = setTimeout(done, SETTLE_MS);
      return () => clearTimeout(id);
    } catch { /* no storage: nothing to show */ }
  }, []);

  if (!open) return null;
  const finish = () => { done(); setOpen(false); };
  // Only the OS permission here: the subscription is saved once the user logs in (usePush picks up a granted permission).
  const ask = async () => {
    if ('Notification' in window) await Notification.requestPermission().catch(() => null);
    finish();
  };
  return (
    <div className="onb" role="dialog" aria-label={t('onb.label')}>
      <h2>{rich(t('onb.pushTitle'))}</h2>
      <p className="desc">{t('onb.pushDesc')}</p>
      <div className="art">
        <div className="lock-preview" aria-hidden>
          <div className="clock"><b>7:42</b>{t('onb.pushClockSub')}</div>
          <div className="noti">
            <img className="ic" src="/icon.svg?v=2" alt="" />
            <div><b>{t('onb.pushNotiTitle')}</b><p>{rich(t('onb.pushNotiBody'))}</p></div>
          </div>
        </div>
      </div>
      <button className="btn block" onClick={ask}>{t('onb.pushAllow')}</button>
      <div className="later"><button className="link-btn" onClick={finish}>{t('onb.later')}</button></div>
    </div>
  );
}
