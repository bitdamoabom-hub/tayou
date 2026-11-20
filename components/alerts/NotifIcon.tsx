// The round icon of a 받은 알림 card, in its category color; a dot when not seen yet.
import { AlarmClock, ArrowDownToLine, Bus, TrainFront, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { NotifCategory } from '@/lib/notifications.ts';

export const CATEGORY_ICON: Record<NotifCategory, LucideIcon> = { subway: TrainFront, bus: Bus, routine: AlarmClock, ride: ArrowDownToLine, notice: TriangleAlert };

export default function NotifIcon({ category, unread }: { category: NotifCategory; unread: boolean }) {
  const Icon = CATEGORY_ICON[category];
  return <span className={`af-ic ${category}`}><Icon size={21} aria-hidden />{unread && <i className="af-dot" aria-label="새 알림" />}</span>;
}
