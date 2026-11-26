'use client';
// 휴대폰 알림 on 내 정보: a switch when this device can get alerts, else what to do (blocked, iPhone not on the home screen,
// unsupported). Logic: components/usePush.ts.
import { Bell, BellOff } from 'lucide-react';
import { isNativeApp } from '@/lib/native.ts';
import type { Key } from '@/lib/i18n/index.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { usePush } from '../usePush.ts';

const HELP: Record<'denied' | 'ios-home' | 'unsupported', [Key, Key]> = {
  denied: ['me.push.deniedTitle', 'me.push.deniedWeb'],
  'ios-home': ['me.push.iosTitle', 'me.push.iosSub'],
  unsupported: ['me.push.unsupTitle', 'me.push.unsupSub'],
};

export default function PushCard({ onMessage }: { onMessage: (m: string) => void }) {
  const t = useT();
  const { state, enable, disable } = usePush({ onMessage });
  if (state === 'loading') return <div className="skeleton me-push-skel" />;
  if (state === 'denied' || state === 'ios-home' || state === 'unsupported') {
    const [title, sub] = state === 'denied' && isNativeApp() ? [HELP.denied[0], 'me.push.deniedApp' as const] : HELP[state];
    return (
      <section className="me-push blocked">
        <span className="me-push-ic"><BellOff size={22} aria-hidden /></span>
        <span className="me-tx"><b>{t(title)}</b><small>{t(sub)}</small></span>
      </section>
    );
  }
  const on = state === 'on';
  return (
    <section className={`me-push${on ? '' : ' off'}`}>
      <span className="me-push-ic">{on ? <Bell size={22} aria-hidden /> : <BellOff size={22} aria-hidden />}</span>
      <span className="me-tx" id="push-label">
        <b>{on ? t('me.push.on') : t('me.push.off')}</b>
        <small>{on ? t('me.push.onSub') : t('me.push.offSub')}</small>
      </span>
      <button className="switch" role="switch" aria-checked={on} aria-labelledby="push-label" onClick={on ? disable : enable} />
    </section>
  );
}
