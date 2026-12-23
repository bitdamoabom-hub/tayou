'use client';
// 알림 tab, one page: the next alert in the header, 오늘 as a line (alert windows, received alerts, legs ahead), 출퇴근 루틴 (+ 길찾기로 루틴 만들기), 버스 알림, 지하철 알림
// (in-tab QuickAlertSheet, on/off, ⋯ → 수정·삭제 with 되돌리기), then 휴대폰 알림 and 휴가 모드.
import { useState, type ReactNode } from 'react';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineSets from '@/components/RoutineSets.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import QuickAlertSheet from '@/components/alerts/QuickAlertSheet.tsx';
import RouteRoutineSheet from '@/components/alerts/RouteRoutineSheet.tsx';
import AlertRow from '@/components/alerts/AlertRow.tsx';
import TodayCard from '@/components/alerts/TodayCard.tsx';
import PushRow from '@/components/alerts/PushRow.tsx';
import VacationCard from '@/components/alerts/VacationCard.tsx';
import LoginCard from '@/components/alerts/LoginCard.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useMyAlerts } from '@/components/alerts/useMyAlerts.ts';
import { useNotifications } from '@/components/alerts/useNotifications.ts';
import { scheduleText, statusOf, whenText, subwayScheduleText, subwayStatusOf, subwayWhenText, ampm, type AlertItem, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import Sheet from '@/components/Sheet.tsx';
import AlertForm from '@/components/AlertForm.tsx';
import SubwayAlertSheet from '@/components/SubwayAlertSheet.tsx';
import { PassCard } from '@/components/PassGate.tsx';
import { buzz } from '@/lib/haptics.ts';
import { headline, routineCard, todayTimeline } from '@/lib/alerts-summary.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { useNow } from '@/lib/use-now.ts';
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
  /** 5분 일찍 / 5분 늦게 on a regular subway alert that rang today: from the next ring on. */
  async function shift(a: SubwayAlertItem, by: 5 | -5) {
    const r = await fetch(`/api/subway/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shift: by }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return m.setMsg(d?.error ?? t('alerts.err.update'));
    buzz(); m.load(); flash(t('subway.lv.shifted', { time: ampm(d.startTime, t) }));
  }
  const legs = sets.max ? sets.legs : []; // lapsed: the sets stay saved but their alerts are off
  const bus = (m.alerts ?? []).filter(a => !a.routine), subway = (m.subAlerts ?? []).filter(a => !a.routine); // routine alerts show as their set
  const now = new Date(useNow(60_000)), clock = kstNow(now);
  const rest = me?.pausedUntil && me.pausedUntil >= clock.date ? me.pausedUntil : null; // 휴가 모드: only one-off alerts go out
  const card = rest ? null : routineCard(legs, now, t);
  const today = todayTimeline({ bus: (m.alerts ?? []).filter(a => !rest || a.once_on), subway: (m.subAlerts ?? []).filter(a => !rest || a.once_on), legs: rest ? [] : legs, now,
    got: (got ?? []).map(n => ({ sentAt: n.sentAt, title: n.title, body: n.body, cat: categoryOf(n) })) }, t);
  const watching = [...(m.alerts ?? []).filter(a => statusOf(a, rest) === 'watching').map(a => t('alerts.busNo', { n: a.route_name })),
    ...(m.subAlerts ?? []).filter(a => subwayStatusOf(a, rest) === 'watching').map(a => `${LINES[a.line_id]?.name ?? ''} ${a.name}`.trim())];
  const top = !me || !m.alerts ? null : headline({ watching, today, card }, t)
    ?? (rest ? { when: '', title: t('alerts.top.rest', { m: Number(rest.slice(5, 7)), d: Number(rest.slice(8)) }), sub: '' } : { when: '', title: t('alerts.hero'), sub: '' });

  return (
    <div className="page al">
      <header className={`al-top${me === null ? ' out' : ''}`}>
        <div className="al-bar">
          <h1>{t('tab.alerts')}</h1>
          {me && <button type="button" className="al-new" onClick={() => setAdding('all')}><BellPlus size={18} aria-hidden /> {t('alerts.quickAdd.cta')}</button>}
        </div>
        {me === null ? <p className="al-next">{rich(t('alerts.heroOut'))}</p>
          : <p className="al-next">{top && <>{top.when && <b>{top.when} </b>}{top.title}{top.sub && <small>{top.sub}</small>}</>}</p>}
      </header>
      {m.failed ? <div className="al-sec"><LoadError what={t('alerts.err.load')} onRetry={m.load} /></div>
        : me === undefined || (me && m.alerts === null) ? <div className="skeleton al-skel" /> : !me ? <LoginCard /> : (
        <>
          {m.msg && <p className="error">{m.msg}</p>}
          {m.msg && m.upgrade && <UpgradeLink />}
          <Section title={t('alerts.sec.today')}><TodayCard items={today} now={clock.time.slice(0, 5)} /></Section>
          <Section title={t('alerts.routine.title')}>
            <RoutineSets legs={sets.legs} max={sets.max} soon={card ? { id: card.leg.id, now: card.state === 'now' } : undefined} onMake={() => setRouteRoutine(true)} onEdit={no => setEditing({ set: no })} onChange={() => { m.loadSets(); m.load(); }} onError={m.setMsg} />
          </Section>
          <Section title={t('alerts.sec.bus')} count={bus.length} onAdd={() => setAdding('bus')}>
            {bus.length ? (
              <div className="al-card">
                {bus.map(a => (
                  <AlertRow key={a.id} mode="bus" title={a.route_name} status={statusOf(a, me.pausedUntil)} active={a.active}
                    lines={[stopLabel(a.station_name), `${scheduleText(a, t)}, ${whenText(a, t)}`]} switchLabel={t('alerts.switchBus', { name: a.route_name })}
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
                      lines={[`${line ? lineName(line.name, lang) : ''} ${t('alerts.toward', { name: stationName(a.heading, lang) })}`.trim(), `${subwayScheduleText(a, t)}, ${subwayWhenText(a, t)}`]}
                      switchLabel={t('alerts.switchSubway', { name: stopLabel(a.name) })} onToggle={a.once_on ? undefined : () => m.toggleSubway(a)} onEdit={a.once_on ? undefined : () => setEditing({ subway: a })} onDelete={() => m.removeSubway(a)}>
                      {a.kind === 'arrival' && !a.once_on && a.active && subwayStatusOf(a, me.pausedUntil) === 'sent' && (
                        <span className="al-rate"><small>{t('subway.lv.rate')}</small>
                          <button type="button" onClick={() => shift(a, -5)}>{t('subway.lv.early5')}</button><button type="button" onClick={() => shift(a, 5)}>{t('subway.lv.late5')}</button></span>
                      )}
                    </AlertRow>
                  );
                })}
              </div>
            ) : <div className="al-card al-none"><span>{t('alerts.emptySubway')}</span><button type="button" className="btn" onClick={() => setAdding('subway')}>{t('alerts.pickStation')}</button></div>}
          </Section>
          <div className="al-card al-foots">
            <PushRow onMessage={m.setMsg} />
            <VacationCard until={me.pausedUntil} onChange={m.pause} />
          </div>
          <p className="al-end">{t('alerts.foot')}</p>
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
