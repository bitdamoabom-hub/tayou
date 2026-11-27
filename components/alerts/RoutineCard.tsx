// 다음 출퇴근 알림: the leg running now or the next one, and its set's 출근·퇴근. Computed from the legs alone (no live arrivals).
import { AlarmClock } from 'lucide-react';
import { busNames, legName, legWhat, legWhere, type RoutineCardData } from '@/lib/alerts-summary.ts';
import { LINES } from '@/lib/subway.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { useStopNames } from '@/lib/use-stop-names.ts';

export default function RoutineCard({ card }: { card: RoutineCardData }) {
  const t = useT();
  useStopNames();
  const { leg } = card;
  return (
    <section className="af-routine" aria-label={t('alerts.card.label')}>
      <div className="af-routine-h"><AlarmClock size={15} aria-hidden /> {card.state === 'now' ? t('alerts.card.now', { leg: legName(leg, t) }) : t('alerts.card.next')}</div>
      <div className="af-routine-big">{card.when} · {legWhat(leg, t)}</div>
      <div className="af-routine-sub">{legWhere(leg, t)}{leg.walkMin ? ` · ${t('alerts.when.walk', { n: leg.walkMin })}` : ''} · {t('alerts.leaveNote')}</div>
      {card.legs.length > 1 && (
        <div className="af-legs">
          {card.legs.map(l => (
            <span key={l.id} className={`af-leg${l.id === leg.id ? ' on' : ''}`}>{legName(l, t)}<b>{l.startTime} · {l.kind === 'bus' ? busNames(l.routeName ?? '', l.alsoRoutes, t) : (l.lineId ? LINES[l.lineId]?.name ?? '' : '')}</b></span>
          ))}
        </div>
      )}
    </section>
  );
}
