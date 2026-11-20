'use client';
// 받은 알림: filter chips and the cards, newest first; seen ones go 30 minutes later (lib/notifications.ts).
import { useEffect, useState } from 'react';
import { AlarmClock, Bus, TrainFront } from 'lucide-react';
import { FILTERS, isVisible, matchesFilter, type NotifFilter } from '@/lib/notifications.ts';
import FilterChips from './FilterChips.tsx';
import NotificationItem from './NotificationItem.tsx';
import { useNotifications } from './useNotifications.ts';

const ICONS = { subway: TrainFront, bus: Bus, routine: AlarmClock } as const;
const CHIPS = FILTERS.map(f => ({ ...f, icon: f.key === 'all' ? undefined : ICONS[f.key] }));

/** Re-render every 30 s: "N분 전" moves on and cards past their time leave. */
function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export default function NotificationFeed() {
  const { items, more, error, loadMore, reload } = useNotifications(true);
  const [filter, setFilter] = useState<NotifFilter>('all');
  const now = useNow(30_000);
  const shown = (items ?? []).filter(n => isVisible(n, now) && matchesFilter(n, filter));

  return (
    <section className="af-feed" aria-label="받은 알림">
      <FilterChips chips={CHIPS} value={filter} onChange={setFilter} label="알림 종류" />
      {items === null && !error && <div className="af-list">{[0, 1, 2].map(i => <div key={i} className="skeleton af-skel" />)}</div>}
      {error && <p className="error">받은 알림을 불러오지 못했어요. <button className="link-btn" onClick={reload}>다시 시도</button></p>}
      {items !== null && (shown.length ? (
        <div className="af-list">{shown.map(n => <NotificationItem key={n.id} n={n} now={now} />)}</div>
      ) : (
        <div className="af-empty">
          <b>{filter === 'all' ? '새로 받은 알림이 없어요' : `${CHIPS.find(c => c.key === filter)!.label} 알림이 없어요`}</b>
          <span>알림이 오면 여기에 모여요</span>
        </div>
      ))}
      {more && <button className="btn ghost block af-more" onClick={loadMore}>더 보기</button>}
      {items !== null && <p className="af-foot">확인한 알림은 30분 뒤 사라져요</p>}
    </section>
  );
}
