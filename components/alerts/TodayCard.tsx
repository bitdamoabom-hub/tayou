// 오늘: alert windows that started or will start today, the alerts that came (highlighted) and the 출퇴근 legs still ahead (dimmed).
// Built by lib/alerts-summary.ts todayTimeline. Design: docs/design/alerts-one-page.html (C).
import type { TimelineItem } from '@/lib/alerts-summary.ts';

export default function TodayCard({ items }: { items: TimelineItem[] }) {
  if (!items.length) return <div className="al-card al-today empty">오늘은 예정된 알림이 없어요</div>;
  return (
    <ol className="al-card al-today">
      {items.map((i, k) => (
        <li key={k} className={i.state}>
          <span className="al-tm">{i.time}</span>
          <span className="al-rail"><i className={i.cat} /></span>
          <span className="al-ev"><b>{i.title}</b><small>{i.sub}</small></span>
        </li>
      ))}
    </ol>
  );
}
