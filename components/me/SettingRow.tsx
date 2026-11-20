// One row in a 내 정보 card: icon, title (+ a small pill), a line under it, and a chevron, a switch or anything on the right.
// A link with href, a button with onClick, else plain.
import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type Props = { icon: LucideIcon; title: ReactNode; sub?: ReactNode; pill?: string; pillWarn?: boolean; tone?: 'accent' | 'subway' | 'danger' | 'plain';
  right?: ReactNode; href?: string; onClick?: () => void };

export default function SettingRow({ icon: Icon, title, sub, pill, pillWarn = false, tone = 'accent', right, href, onClick }: Props) {
  const inner = (
    <>
      <span className={`me-ic ${tone}`}><Icon size={tone === 'plain' || tone === 'danger' ? 19 : 20} aria-hidden /></span>
      <span className="me-tx"><b>{title}{pill && <span className={`me-pill${pillWarn ? ' warn' : ''}`}>{pill}</span>}</b>{sub && <small>{sub}</small>}</span>
      {right ?? ((href || onClick) && <ChevronRight className="me-chev" size={16} aria-hidden />)}
    </>
  );
  const cls = `me-row${tone === 'danger' ? ' danger' : ''}`;
  if (href) return <Link className={cls} href={href}>{inner}</Link>;
  if (onClick) return <button className={cls} onClick={onClick}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}
