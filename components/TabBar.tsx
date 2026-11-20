'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { hasNewReply, markTownSeen, useCommunityMe } from '@/lib/community-client.ts';

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

const TABS = [
  { href: '/', label: '홈', ico: icon('M3 11 12 4l9 7v8a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z') },
  { href: '/map', label: '지도', ico: icon('M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z') },
  { href: '/town', label: '동네', ico: icon('M4 5h16v11H10l-4 4v-4H4z') },
  { href: '/alerts', label: '알림', ico: icon('M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4') },
  { href: '/me', label: '내 정보', ico: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0') },
];

export default function TabBar() {
  const path = usePathname();
  const { me } = useCommunityMe();
  const [dot, setDot] = useState(false); // a reply to my post or comment since I last opened 동네 (no push)
  useEffect(() => { if (path.startsWith('/town')) { markTownSeen(); setDot(false); } else setDot(hasNewReply(me)); }, [me, path]);
  // 받은 알림 not seen yet (counted at page load); opening the 알림 tab marks them seen, so the dot stays off after that.
  const [alertsSeen, setAlertsSeen] = useState(false);
  useEffect(() => { if (path.startsWith('/alerts')) setAlertsSeen(true); }, [path]);
  const alertDot = !alertsSeen && !path.startsWith('/alerts') && (me?.unread ?? 0) > 0;
  return (
    <nav className="tabbar" aria-label="메뉴">
      {TABS.map(t => (
        <Link key={t.href} href={t.href} aria-current={path === t.href || (t.href === '/alerts' && path.startsWith('/alerts/')) || (t.href === '/town' && path.startsWith('/town/')) || (t.href === '/' && /^\/(buses|subway)(\/|$)/.test(path)) ? 'page' : undefined}>
          {t.ico}
          {t.label}
          {t.href === '/town' && dot && <i className="cm-dot" aria-label="새 댓글" />}
          {t.href === '/alerts' && alertDot && <i className="cm-dot" aria-label="새 알림" />}
        </Link>
      ))}
    </nav>
  );
}
