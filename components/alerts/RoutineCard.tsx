// 다음 출퇴근 알림: the leg running now or the next one, its set's 출근·퇴근, and how many alerts are on. Computed from the legs
// alone (no live arrivals here: the tab adds no polling). Plan: docs/superpowers/plans/2026-11-20-alerts-tab-redesign.md
import { AlarmClock } from 'lucide-react';
import { legWhat, legWhere, type RoutineCardData } from '@/lib/alerts-summary.ts';
import SettingsLink from './SettingsLink.tsx';

export default function RoutineCard({ card, counts }: { card: RoutineCardData; counts: string | null }) {
  const { leg } = card;
  return (
    <section className="af-routine" aria-label="출퇴근 알림">
      <div className="af-routine-h">
        <AlarmClock size={15} aria-hidden /> {card.state === 'now' ? `지금 ${leg.label} 루틴` : `다음 출퇴근 알림 · ${leg.label}`}
        <SettingsLink light />
      </div>
      <div className="af-routine-big">{legWhat(leg)} <span>{card.when}</span></div>
      <div className="af-routine-sub">{legWhere(leg)}{leg.walkMin ? ` · 걸어서 ${leg.walkMin}분` : ''} · 나갈 때 알려 드려요</div>
      {card.legs.length > 1 && (
        <div className="af-legs">
          {card.legs.map(l => (
            <span key={l.id} className={`af-leg${l.id === leg.id ? ' on' : ''}`}>{l.label}<b>{l.startTime} · {l.kind === 'bus' ? `${l.routeName}번` : legWhat(l).replace('지하철 ', '')}</b></span>
          ))}
        </div>
      )}
      {counts && <div className="af-on">켜진 알림 · {counts}</div>}
    </section>
  );
}
