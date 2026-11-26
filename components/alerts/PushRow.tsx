'use client';
// 휴대폰 알림 at the bottom of the 알림 tab: on (→ 내 정보), off (tap to turn on), or why it can't (blocked, iPhone home screen).
import Link from 'next/link';
import { Bell, BellOff, ChevronRight } from 'lucide-react';
import { usePush } from '../usePush.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';

export default function PushRow({ onMessage }: { onMessage: (m: string) => void }) {
  const t = useT();
  const { state, enable } = usePush({ onMessage });
  if (state === 'loading') return null;
  if (state === 'on') return <Link className="al-foot" href="/me"><span className="al-fic on"><Bell size={15} aria-hidden /></span> {t('alerts.push.on')}<ChevronRight className="al-chev" size={16} aria-hidden /></Link>;
  if (state === 'off') return <button className="al-foot" onClick={enable}><span className="al-fic warn"><BellOff size={15} aria-hidden /></span> {rich(t('alerts.push.off'))}<ChevronRight className="al-chev" size={16} aria-hidden /></button>;
  const why = t(state === 'denied' ? 'alerts.push.denied' : state === 'ios-home' ? 'alerts.push.ios' : 'alerts.push.unsupported');
  return <Link className="al-foot" href="/me"><span className="al-fic warn"><BellOff size={15} aria-hidden /></span> {why}<ChevronRight className="al-chev" size={16} aria-hidden /></Link>;
}
