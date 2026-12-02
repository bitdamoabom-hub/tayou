'use client';
// 알림 tab, one page (C): 오늘 (alert windows, received alerts, legs ahead), 출퇴근 루틴 (+ 길찾기로 루틴 만들기), 버스 알림, 지하철 알림
// (in-tab QuickAlertSheet, on/off, ⋯ → 수정·삭제 with 되돌리기), then 휴대폰 알림 and 휴가 모드.
import { useState, type ReactNode } from 'react';
import SkyHeader from '@/components/SkyHeader.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import QuickAlertSheet from '@/components/alerts/QuickAlertSheet.tsx';
import RouteRoutineSheet from '@/components/alerts/RouteRoutineSheet.tsx';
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
import type { SetLeg } from '@/lib/routine-set.ts';
import { LINES } from '@/lib/subway.ts';
import { lineMark, lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { BellPlus } from 'lucide-react';

function Section({ title, count, onAdd, children }: { title: string; count?: number; onAdd?: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <section className="al-sec">
      <h2>
        {title}{count ? <span className="al-n">{count}</span> : null}
        {onAdd && <button type="button" className="al-add" onClick={onAdd}>{t('alerts.add')}</button>}
      </h2>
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
  const [routeRoutine, setRouteRoutine] = useState(false);
  const [making, setMaking] = useState<{ prefill?: SetLeg } | null>(null);
  const [adding, setAdding] = useState<'all' | 'bus' | 'subway' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ bus: AlertItem } | { subway: SubwayAlertItem } | { set: number } | null>(null);
  const saved = () => { setEditing(null); buzz(); m.loadSets(); m.load(); };
  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(cur => (cur === msg ? null : cur)), 3500); };
  const legs = sets.max ? sets.legs : []; // lapsed: the sets stay saved but their alerts are off
  const bus = (m.alerts ?? []).filter(a => !a.routine), subway = (m.subAlerts ?? []).filter(a => !a.routine); // routine alerts show as their set
  const now = new Date();
  const card = routineCard(legs, now, t);
  const today = todayTimeline({ bus: m.alerts ?? [], subway: m.subAlerts ?? [], legs, now,
    got: (got ?? []).map(n => ({ sentAt: n.sentAt, title: n.title, body: n.body, cat: categoryOf(n) })) }, t);

  return (
    <div className="page af al">
      <SkyHeader className={`al-hero${me === null ? ' al-hero-out' : ''}`}>
        <div className="af-eyebrow al-eyebrow">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
          {t('tab.alerts')}
        </div>
        {me === null ? <h1 className="al-out-h">{rich(t('alerts.heroOut'))}</h1> : <h1>{t('alerts.hero')}</h1>}
        {me && (
          <button type="button" className="al-quick-cta" onClick={() => setAdding('all')}>
            <BellPlus size={16} aria-hidden /> {t('alerts.quickAdd.cta')}
          </button>
        )}
      </SkyHeader>
      {m.failed ? <div className="al-sec"><LoadError what={t('alerts.err.load')} onRetry={m.load} /></div>
        : me === undefined || (me && m.alerts === null) ? <div className="skeleton af-card-skel" /> : !me ? <LoginCard /> : (
        <>
          {m.msg && <p className="error">{m.msg}</p>}
          {m.msg && m.upgrade && <UpgradeLink />}
          <Section title={t('alerts.sec.today')}><TodayCard items={today} /></Section>
          <Section title={t('alerts.routine.title')}>
            {card && <RoutineCard card={card} />}
            <RoutineSets legs={sets.legs} max={sets.max} onMake={() => setRouteRoutine(true)} onEdit={no => setEditing({ set: no })} onChange={() => { m.loadSets(); m.load(); }} onError={m.setMsg} />
          </Section>
          <Section title={t('alerts.sec.bus')} count={bus.length} onAdd={() => setAdding('bus')}>
            {bus.length ? (
              <div className="al-card">
                {bus.map(a => (
                  <AlertRow key={a.id} mode="bus" title={a.route_name} status={statusOf(a, me.pausedUntil)} active={a.active}
                    lines={[`${stopLabel(a.station_name)} · ${whenText(a, t)}`, scheduleText(a, t)]} switchLabel={t('alerts.switchBus', { name: a.route_name })}
                    onToggle={a.once_on ? undefined : () => m.toggle(a)} onEdit={a.once_on ? undefined : () => setEditing({ bus: a })} onDelete={() => m.remove(a)} />
                ))}
              </div>
            ) : <div className="al-card al-none"><span>{t('alerts.emptyBus')}</span><button type="button" className="btn" onClick={() => setAdding('bus')}>{t('alerts.findStop')}</button></div>}
          </Section>
          <Section title={t('alerts.sec.subway')} count={subway.length} onAdd={() => setAdding('subway')}>
            {subway.length ? (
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
            ) : <div className="al-card al-none"><span>{t('alerts.emptySubway')}</span><button type="button" className="btn" onClick={() => setAdding('subway')}>{t('alerts.pickStation')}</button></div>}
          </Section>
          <div className="al-card al-foots">
            <PushRow onMessage={m.setMsg} />
            <VacationCard until={me.pausedUntil} onChange={m.pause} />
          </div>
          <p className="af-foot">{t('alerts.foot')}</p>
        </>
      )}
      {adding && (
        <QuickAlertSheet
          initialMode={adding}
          onClose={() => setAdding(null)}
          onSaved={msg => { setAdding(null); m.load(); if (msg) flash(msg); }}
        />
      )}
      {routeRoutine && (
        <RouteRoutineSheet
          onPrefill={leg => { setRouteRoutine(false); setMaking({ prefill: leg }); }}
          onManual={() => { setRouteRoutine(false); setMaking({}); }}
          onClose={() => setRouteRoutine(false)}
        />
      )}
      {making && <RoutineBuilder prefill={making.prefill} onClose={() => setMaking(null)} onSaved={() => { setMaking(null); m.loadSets(); m.load(); }} />}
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
      {(m.undo || toast) && (
        <div className="snackbar" role="status">
          <span className="grow">{m.undo ? m.undo.label : toast}</span>
          {m.undo && <button onClick={m.restore}>{t('alerts.undo')}</button>}
        </div>
      )}
    </div>
  );
}
