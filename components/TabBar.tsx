'use client';
// 4-tab Korea Travel Companion bar: Today (/) · Move (/map) · Kit (/kit) · Trip (/trip).
// Existing routes (/buses, /subway, /alerts, /me) remain reachable and highlight their parent tab cleanly.
import Link from 'next/link';
import { usePath, useT } from '@/lib/i18n/client.tsx';

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

const TABS = [
  { href: '/', label: 'nav.today', ico: icon('M3 11 12 4l9 7v8a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z') },
  { href: '/map', label: 'nav.move', ico: icon('M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z') },
  { href: '/kit', label: 'nav.kit', ico: icon('M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18') },
  { href: '/trip', label: 'nav.trip', ico: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0') },
] as const;

export default function TabBar() {
  const t = useT();
  const path = usePath();
  const isCurrent = (href: string) => {
    if (href === '/') return path === '/';
    if (href === '/map') return path === '/map' || /^\/(collections|buses|bus|subway|route|way)(\/|$)/.test(path);
    if (href === '/kit') return path === '/kit' || path.startsWith('/kit/');
    if (href === '/trip') return path === '/trip' || /^\/(trip|alerts|me)(\/|$)/.test(path);
    return false;
  };
  return (
    <div className="tabbar-dock">
      <nav className="tabbar" aria-label={t('tab.menu')}>
        {TABS.map(tab => (
          <Link key={tab.href} href={tab.href} aria-current={isCurrent(tab.href) ? 'page' : undefined}>
            {tab.ico}
            <span>{t(tab.label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
