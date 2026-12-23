'use client';
// "내 알림": the first 3 alerts (bus, then subway) as rows of one card, or a login card. Shown on the bus screen.
// Design: docs/design/home-lower.html (A)
import Link from 'next/link';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayTitle, subwayWhenText, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import StatusPill from './StatusPill.tsx';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { Bus, Moon, Sunrise, TrainFront } from 'lucide-react';

const SUB_ICON = { last: <Moon size={20} strokeWidth={1.75} />, first: <Sunrise size={20} strokeWidth={1.75} />, arrival: <TrainFront size={20} strokeWidth={1.75} /> };

export default function MyAlerts({ me, alerts, subway = [] }: { me: Me | undefined; alerts: AlertItem[]; subway?: SubwayAlertItem[] }) {
  const t = useT();
  useStopNames();
  const lang = useLang();
  const total = alerts.length + subway.length;
  return (
    <>
      <div className="section-title"><span>{t('alerts.my.title')}</span>{me && total > 0 && <Link href="/alerts">{t('alerts.my.all')}</Link>}</div>
      {me === null && (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>{t('alerts.my.login')}</p>
          <a className="btn block google" href="/login?go=1">{t('common.google')}</a>
        </div>
      )}
      {me && total === 0 && (
        <div className="card al-empty">
          <b>{t('alerts.my.empty')}</b>
          <p>{rich(t('alerts.my.emptyBus'))}</p>
        </div>
      )}
      {me && total > 0 && (
        <div className="card al-list">
          {alerts.slice(0, 3).map(a => (
            <div className="al-row" key={a.id}>
              <span className="pick-ico" aria-hidden>{a.kind === 'last' ? <Moon size={20} strokeWidth={1.75} /> : <Bus size={20} strokeWidth={1.75} />}</span>
              <div className="grow">
                <div className="al-t ellipsis">{a.route_name} <span>· {whenText(a, t)}</span></div>
                <div className="al-m ellipsis">{stopLabel(a.station_name)} · {scheduleText(a, t)}</div>
              </div>
              <StatusPill status={statusOf(a, me.pausedUntil)} />
            </div>
          ))}
          {subway.slice(0, Math.max(0, 3 - alerts.length)).map(a => (
            <div className="al-row" key={`s${a.id}`}>
              <span className="pick-ico" aria-hidden>{SUB_ICON[a.kind]}</span>
              <div className="grow">
                <div className="al-t ellipsis">{subwayTitle(a, t, lang)}</div>
                <div className="al-m ellipsis">{subwayWhenText(a, t)} · {subwayScheduleText(a, t)}</div>
              </div>
              <StatusPill status={subwayStatusOf(a, me.pausedUntil)} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
