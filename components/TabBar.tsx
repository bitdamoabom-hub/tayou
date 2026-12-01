'use client';
import Link from 'next/link';
import { usePath, useT } from '@/lib/i18n/client.tsx';
import { useEffect, useState } from 'react';
import { hasNewReply, markTownSeen, useCommunityMe } from '@/lib/community-client.ts';

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

const TABS = [
  { href: '/', label: 'tab.home', ico: icon('M3 11 12 4l9 7v8a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z') },
  { href: '/map', label: 'tab.map', ico: icon('M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z') },
  { href: '/town', label: 'tab.town', ico: icon('M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14') },
  { href: '/alerts', label: 'tab.alerts', ico: icon('M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4') },
  { href: '/me', label: 'tab.me', ico: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0') },
] as const;

export default function TabBar() {
  const t = useT();
  const path = usePath();
  const { me } = useCommunityMe();
  const [dot, setDot] = useState(false); // a reply to my post or comment since I last opened 동네 (no push)
  useEffect(() => { if (path.startsWith('/town')) { markTownSeen(); setDot(false); } else setDot(hasNewReply(me)); }, [me, path]);
  // 받은 알림 not seen yet (counted at page load); opening the 알림 tab marks them seen, so the dot stays off after that.
  const [alertsSeen, setAlertsSeen] = useState(false);
  useEffect(() => { if (path.startsWith('/alerts')) setAlertsSeen(true); }, [path]);
  const alertDot = !alertsSeen && !path.startsWith('/alerts') && (me?.unread ?? 0) > 0;
  return (
    <nav className="tabbar" aria-label={t('tab.menu')}>
      {TABS.map(tab => (
        <Link key={tab.href} href={tab.href} aria-current={path === tab.href || (tab.href === '/alerts' && path.startsWith('/alerts/')) || (tab.href === '/town' && path.startsWith('/town/')) || (tab.href === '/' && /^\/(buses|subway|card)(\/|$)/.test(path)) ? 'page' : undefined}>
          {tab.ico}
          {t(tab.label)}
          {tab.href === '/town' && dot && <i className="cm-dot" aria-label={t('tab.newReply')} />}
          {tab.href === '/alerts' && alertDot && <i className="cm-dot" aria-label={t('tab.newAlert')} />}
        </Link>
      ))}
    </nav>
  );
}
