'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/', label: '지도', ico: '🗺️' },
  { href: '/alerts', label: '내 알림', ico: '🔔' },
];

export default function TabBar() {
  const path = usePathname();
  return (
    <nav className="tabbar" aria-label="메뉴">
      {TABS.map(t => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? 'page' : undefined}>
          <span className="ico" aria-hidden>{t.ico}</span>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
