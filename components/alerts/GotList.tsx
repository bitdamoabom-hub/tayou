'use client';
// 받은 알림 under the board: when each came and what it said. A regular subway alert can be moved 5 minutes earlier or later from here.
import { useState } from 'react';
import { Check } from 'lucide-react';
import type { SubwayAlertItem } from '@/lib/alerts-client.ts';
import { clockOf, type NotifItem } from '@/lib/notifications.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { LINES, stationTitle } from '@/lib/subway.ts';
import { useT } from '@/lib/i18n/client.tsx';

/** onShift moves the alert's time and resolves to what to say ("다음부터 오전 7:55쯤…"), null = it couldn't. */
export default function GotList({ items, subway, today, onShift }: { items: NotifItem[]; subway: SubwayAlertItem[]; today: string; onShift: (a: SubwayAlertItem, by: 5 | -5) => Promise<string | null> }) {
  const t = useT();
  const [rated, setRated] = useState<Record<string, { say: string; by: 0 | 5 | -5 }>>({});
  /** The one alert it came from; two of a kind at the station (both ways) can't be told apart, so neither is asked about. */
  const from = (n: NotifItem) => {
    if (n.mode !== 'subway' || n.kind !== 'arrival' || n.routine) return null;
    const same = subway.filter(a => a.kind === 'arrival' && !a.once_on && !a.routine && a.active && stationTitle(a.name) === n.place && n.title.includes(LINES[a.line_id]?.name ?? '?'));
    return same.length === 1 ? same[0] : null;
  };
  const rate = async (a: SubwayAlertItem, by: 0 | 5 | -5) => {
    const say = by ? await onShift(a, by) : t('alerts.got.keep');
    if (say) setRated(r => ({ ...r, [a.id]: { say, by } }));
  };
  const undo = async (a: SubwayAlertItem) => {
    const { by } = rated[a.id];
    if (!by || await onShift(a, by === 5 ? -5 : 5)) setRated(({ [a.id]: _, ...r }) => r);
  };
  return (
    <section className="al-sec">
      <h2>{t('alerts.got.title')}</h2>
      <ul className="al-got">
        {items.map((n, i) => {
          const a = from(n), ask = a && items.findIndex(x => from(x) === a) === i ? a : null; // the latest one only
          return (
            <li key={n.id}>
              <time dateTime={n.sentAt}>{kstNow(new Date(n.sentAt)).date !== today && <small>{t('alerts.got.yesterday')}</small>}{clockOf(n.sentAt)}</time>
              <div>
                <p>{n.body || n.title}</p>
                {n.place && <small>{n.place}</small>}
                {ask && (rated[ask.id]
                  ? <p className="al-rated" role="status"><Check size={16} aria-hidden /><span>{rated[ask.id].say}</span><button type="button" onClick={() => undo(ask)}>{t('alerts.undo')}</button></p>
                  : <div className="al-rate" role="group" aria-label={t('subway.lv.rate')}>
                      <button type="button" onClick={() => rate(ask, -5)}>{t('subway.lv.early5')}</button><button type="button" onClick={() => rate(ask, 0)}>{t('alerts.got.good')}</button><button type="button" onClick={() => rate(ask, 5)}>{t('subway.lv.late5')}</button>
                    </div>)}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="al-end">{t('alerts.foot')}</p>
    </section>
  );
}
