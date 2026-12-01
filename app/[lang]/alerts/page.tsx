'use client';
// 알림 tab, one page (C): 오늘 (alert windows, received alerts, legs ahead), 출퇴근 루틴 (+ 루틴 만들기), 버스 알림, 지하철 알림 (on/off, ⋯ → 수정·삭제
// with 되돌리기), then 휴대폰 알림 and 휴가 모드. Plan: docs/superpowers/plans/2026-11-20-alerts-one-page.md · Design: docs/design/alerts-one-page.html (C)
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Bell, Lightbulb } from 'lucide-react';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import AlertRow from '@/components/alerts/AlertRow.tsx';
import TodayCard from '@/components/alerts/TodayCard.tsx';
import RoutineCard from '@/components/alerts/RoutineCard.tsx';
import PushRow from '@/components/alerts/PushRow.tsx';
import VacationCard from '@/components/alerts/VacationCard.tsx';
import LoginCard from '@/components/alerts/LoginCard.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useMyAlerts } from '@/components/alerts/useMyAlerts.ts';
import { useNotifications } from '@/components/alerts/useNotifications.ts';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayWhenText, type AlertItem, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import Sheet from '@/components/Sheet.tsx';
import AlertForm from '@/components/AlertForm.tsx';
import SubwayAlertSheet from '@/components/SubwayAlertSheet.tsx';
import { PassCard } from '@/components/PassGate.tsx';
import { buzz } from '@/lib/haptics.ts';
import { routineCard, todayTimeline } from '@/lib/alerts-summary.ts';
import { categoryOf } from '@/lib/notifications.ts';
import { LINES } from '@/lib/subway.ts';
import { lineMark, lineName, stationLabel, stationName } from '@/lib/station-names.ts';

import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';

function Section({ title, count, add, children }: { title: string; count?: number; add?: string; children: ReactNode }) {
  const t = useT();
  return (
    <section className="al-sec">
      <h2>{title}{count ? <span className="al-n">{count}</span> : null}{add && <Link className="al-add" href={add}>{t('alerts.add')}</Link>}</h2>
      {children}
    </section>
  );
}

export default function AlertsPage() {
  const t = useT();
  useStopNames();
  const lang = useLang();
  const m = useMyAlerts();
  const { me, sets } = m;
  const { items: got } = useNotifications(!!me);
  const [making, setMaking] = useState(false);
  const [tab, setTab] = useState<'bus' | 'subway'>('bus');
  const [editing, setEditing] = useState<{ bus: AlertItem } | { subway: SubwayAlertItem } | { set: number } | null>(null);
  const saved = () => { setEditing(null); buzz(); m.loadSets(); m.load(); };
  const legs = sets.max ? sets.legs : []; // lapsed: the sets stay saved but their alerts are off
  const bus = (m.alerts ?? []).filter(a => !a.routine), subway = (m.subAlerts ?? []).filter(a => !a.routine); // routine alerts show as their set
  const now = new Date();
  const card = routineCard(legs, now, t);
  const today = todayTimeline({ bus: m.alerts ?? [], subway: m.subAlerts ?? [], legs, now,
    got: (got ?? []).map(n => ({ sentAt: n.sentAt, title: n.title, body: n.body, cat: categoryOf(n) })) }, t);

  return (
    <div className="page af al">
      <h1 className="al-top"><Bell size={20} fill="currentColor" aria-hidden /> {t('tab.alerts')}</h1>
      <header className="al-clean-hero">
        <div className="al-clean-tx">
          <h2 className="al-clean-h">{rich(t('alerts.v2.hero'))}</h2>
          <p className="al-clean-sub">{t('alerts.v2.sub')}</p>
        </div>
        <img className="al-clean-art" src="/art/alerts-bus.jpg" alt="" aria-hidden="true" />
      </header>
      {m.failed ? <div className="al-sec"><LoadError what={t('alerts.err.load')} onRetry={m.load} /></div>
        : me === undefined || (me && m.alerts === null) ? <div className="skeleton af-card-skel" /> : !me ? <LoginCard /> : (
        <>
          {m.msg && <p className="error">{m.msg}</p>}
          {m.msg && m.upgrade && <UpgradeLink />}
          <div className="al-tabs" role="tablist">
            {(['bus', 'subway'] as const).map(k => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {t(k === 'bus' ? 'alerts.sec.bus' : 'alerts.sec.subway')}{(k === 'bus' ? bus : subway).length ? <span className="al-n">{(k === 'bus' ? bus : subway).length}</span> : null}
              </button>
            ))}
          </div>
          <Section title={t('alerts.v2.saved')} add={tab === 'bus' ? '/map?find=1' : '/subway'}>
            {tab === 'bus' ? (bus.length ? (
              <div className="al-card">
                {bus.map(a => (
                  <AlertRow key={a.id} mode="bus" title={a.route_name} status={statusOf(a, me.pausedUntil)} active={a.active}
                    lines={[`${stopLabel(a.station_name)} · ${whenText(a, t)}`, scheduleText(a, t)]} switchLabel={t('alerts.switchBus', { name: a.route_name })}
                    onToggle={a.once_on ? undefined : () => m.toggle(a)} onEdit={a.once_on ? undefined : () => setEditing({ bus: a })} onDelete={() => m.remove(a)} />
                ))}
              </div>
            ) : <div className="al-card al-none"><span>{t('alerts.emptyBus')}</span><Link className="btn" href="/map">{t('alerts.findStop')}</Link></div>) : (subway.length ? (
              <div className="al-card">
                {subway.map(a => {
                  const line = LINES[a.line_id];
                  return (
                    <AlertRow key={`s${a.id}`} mode="subway" title={stationLabel(a.name, lang)} status={subwayStatusOf(a, me.pausedUntil)} active={a.active}
                      badge={line ? { text: lineMark(line.name, lang), color: line.color } : undefined}
                      lines={[`${line ? lineName(line.name, lang) : ''} ${t('alerts.toward', { name: stationName(a.heading, lang) })} · ${subwayWhenText(a, t)}`.trim(), subwayScheduleText(a, t)]}
                      switchLabel={t('alerts.switchSubway', { name: stopLabel(a.name) })} onToggle={() => m.toggleSubway(a)} onEdit={() => setEditing({ subway: a })} onDelete={() => m.removeSubway(a)} />
                  );
                })}
              </div>
            ) : <div className="al-card al-none"><span>{t('alerts.emptySubway')}</span><Link className="btn" href="/subway">{t('alerts.pickStation')}</Link></div>)}
          </Section>
          <div className="al-tip">
            <span className="al-tip-ic" aria-hidden><Lightbulb size={20} /></span>
            <span><b>{t('alerts.v2.tip')}</b><small>{t('alerts.v2.tipSub')}</small></span>
          </div>
          <Section title={t('alerts.sec.today')}><TodayCard items={today} /></Section>
          <Section title={t('alerts.routine.title')}>
            {card && <RoutineCard card={card} />}
            <RoutineSets legs={sets.legs} max={sets.max} onMake={() => setMaking(true)} onEdit={no => setEditing({ set: no })} onChange={() => { m.loadSets(); m.load(); }} onError={m.setMsg} />
          </Section>
          <div className="al-card al-foots">
            <PushRow onMessage={m.setMsg} />
            <VacationCard until={me.pausedUntil} onChange={m.pause} />
          </div>
          <p className="af-foot">{t('alerts.foot')}</p>
        </>
      )}
      {making && <RoutineBuilder onClose={() => setMaking(false)} onSaved={() => { setMaking(false); m.loadSets(); m.load(); }} />}
      {editing && 'bus' in editing && (
        <Sheet label={t('alerts.editTitle')} full onClose={() => setEditing(null)}>
          <AlertForm edit={editing.bus} onCancel={() => setEditing(null)} onSaved={saved} />
        </Sheet>
      )}
      {editing && 'subway' in editing && <SubwayAlertSheet edit={editing.subway} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing && 'set' in editing && <RoutineBuilder edit={sets.legs.filter(l => l.setNo === editing.set)} onClose={() => setEditing(null)} onSaved={saved} />}
      {m.passNext && (
        <Sheet label={t('alerts.pass.label')} onClose={() => m.setPassNext(null)}>
          <PassCard onPassed={() => { m.passNext?.(); m.setPassNext(null); }} onClose={() => m.setPassNext(null)} />
        </Sheet>
      )}
      {m.undo && (
        <div className="snackbar" role="status">
          <span className="grow">{m.undo.label}</span>
          <button onClick={m.restore}>{t('alerts.undo')}</button>
        </div>
      )}
    </div>
  );
}
