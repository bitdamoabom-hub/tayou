'use client';
import { isNativeApp } from '@/lib/native.ts';
import { Bell } from 'lucide-react';
import { usePush } from './usePush.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

/** "휴대폰 알림 켜기": registers the service worker and saves this device's push subscription (logic: usePush).
 * quiet (alert forms): renders nothing once push is on, and shows its own messages. */
export default function PushButton({ onMessage, quiet = false }: { onMessage?: (m: string) => void; quiet?: boolean }) {
  const t = useT();
  const { state, msg: ownMsg, enable, disable } = usePush({ onMessage });
  if (state === 'loading') return null;
  if (quiet && state === 'on') return ownMsg ? <p className="muted">{ownMsg}</p> : null;
  if (state === 'ios-home') return (
    <div className="banner">{rich(t('push.iosHome'))}</div>
  );
  if (state === 'unsupported') return <div className="banner">{t('push.unsupported')}</div>;
  if (state === 'denied') return isNativeApp()
    ? <div className="banner">{rich(t('push.deniedApp'))}</div>
    : <div className="banner">{rich(t('push.deniedWeb'))}</div>;
  if (state === 'on') return (
    <>
      <button className="btn ghost block" onClick={disable}><Bell size={16} aria-hidden /> {t('push.onOff')}</button>
      {ownMsg && <p className="muted">{ownMsg}</p>}
    </>
  );
  return (
    <>
      {quiet && <div className="banner">{t('push.offWarn')}</div>}
      {ownMsg && <p className="muted">{ownMsg}</p>}
      <button className="btn block" onClick={enable}><Bell size={16} aria-hidden /> {t('push.enable')}</button>
    </>
  );
}
