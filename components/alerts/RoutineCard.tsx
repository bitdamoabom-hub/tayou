// 다음 출퇴근 알림: the leg running now or the next one, and its set's 출근·퇴근. Computed from the legs alone (no live arrivals).
import { AlarmClock } from 'lucide-react';
import { busNames, legWhat, legWhere, type RoutineCardData } from '@/lib/alerts-summary.ts';

export default function RoutineCard({ card }: { card: RoutineCardData }) {
  const { leg } = card;
  return (
    <section className="af-routine" aria-label="다음 출퇴근 알림">
      <div className="af-routine-h"><AlarmClock size={15} aria-hidden /> {card.state === 'now' ? `지금 ${leg.label} 루틴` : `출퇴근 루틴 · 다음 알림`}</div>
      <div className="af-routine-big">{card.when} · {legWhat(leg)}</div>
      <div className="af-routine-sub">{legWhere(leg)}{leg.walkMin ? ` · 걸어서 ${leg.walkMin}분` : ''} · 나갈 때 알려 드려요</div>
      {card.legs.length > 1 && (
        <div className="af-legs">
          {card.legs.map(l => (
            <span key={l.id} className={`af-leg${l.id === leg.id ? ' on' : ''}`}>{l.label}<b>{l.startTime} · {l.kind === 'bus' ? busNames(l.routeName ?? '', l.alsoRoutes) : legWhat(l).replace('지하철 ', '')}</b></span>
          ))}
        </div>
      )}
    </section>
  );
}
