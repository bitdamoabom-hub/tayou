'use client';
// iPhone often forgets a website's location grant when the app closes, so the home asks again every time.
// Only the phone's settings fix that: shown once as a sheet, and always in 내 정보.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import { ONBOARDED_KEY } from './Onboarding.tsx';
import { isIos } from '@/lib/ios.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

const SEEN_KEY = 'tayou.iosGeoTip';

export function IosGeoSteps() {
  const t = useT();
  return (
    <ol className="ios-geo">
      <li>{rich(t('iosGeo.step1'))}<span className="muted">{t('iosGeo.step1Old')}</span></li>
      <li>{rich(t('iosGeo.step2'))}</li>
    </ol>
  );
}

/** Once per install, from the visit after onboarding (so the two never stack). */
export default function IosGeoTip() {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      if (!isIos() || localStorage.getItem(ONBOARDED_KEY) !== '1' || localStorage.getItem(SEEN_KEY)) return;
      localStorage.setItem(SEEN_KEY, '1');
      setOpen(true);
    } catch { /* no storage: skip rather than show it every time */ }
  }, []);
  if (!open) return null;
  return (
    <Sheet label={t('iosGeo.label')} fit onClose={() => setOpen(false)}>
      <h2>{t('iosGeo.title')}</h2>
      <p className="muted">{t('iosGeo.why')}</p>
      <IosGeoSteps />
      <p className="muted">{t('iosGeo.again')}</p>
      <button className="btn block" onClick={() => setOpen(false)}>{t('onb.ok')}</button>
    </Sheet>
  );
}
