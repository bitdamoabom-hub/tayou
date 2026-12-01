'use client';
// Hidden Gems 4-tab bar: 홈 (매거진·티어 랭킹), 지도 (숨은 맛집 지도 & 길찾기), 제보 (제보·동네 광장), 마이 (미식가 티어 & 교통 도구).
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
  { href: '/town', label: 'tab.town', ico: icon('M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z') },
  { href: '/me', label: 'tab.me', ico: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0') },
] as const;

export default function TabBar() {
  const t = useT();
  const path = usePath();
  const { me } = useCommunityMe();
  const [dot, setDot] = useState(false);
  useEffect(() => { if (path.startsWith('/town')) { markTownSeen(); setDot(false); } else setDot(hasNewReply(me)); }, [me, path]);

  const active = (href: string) =>
    path === href
    || (href === '/town' && path.startsWith('/town/'))
    || (href === '/me' && /^\/(buses|subway|alerts|card|admin)(\/|$)/.test(path));

  return (
    <nav className="tabbar" aria-label={t('tab.menu')}>
      {TABS.map(tab => (
        <Link key={tab.href} href={tab.href} aria-current={active(tab.href) ? 'page' : undefined}>
          {tab.ico}
          {t(tab.label)}
          {tab.href === '/town' && dot && <i className="cm-dot" aria-label={t('tab.newReply')} />}
        </Link>
      ))}
    </nav>
  );
}
