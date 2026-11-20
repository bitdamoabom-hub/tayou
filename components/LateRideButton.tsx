// 방금 떠난 버스·열차: 탔어요 after it pulled out. One bold line (what I got on) and a small one (where it is next), so a long
// station name never breaks the sentence in half. Plan: docs/superpowers/plans/2026-11-19-late-ride.md
import { ChevronRight, type LucideIcon } from 'lucide-react';

type Props = { icon: LucideIcon; title: string; sub: string; onClick: () => void; className?: string };

export default function LateRideButton({ icon: Icon, title, sub, onClick, className }: Props) {
  return (
    <button className={`late-ride${className ? ` ${className}` : ''}`} onClick={onClick}>
      <span className="lr-ic"><Icon size={18} aria-hidden /></span>
      <span className="lr-tx"><b>{title}</b><small>{sub}</small></span>
      <ChevronRight className="lr-go" size={18} aria-hidden />
    </button>
  );
}
