'use client';
// 알림 tab, a page to check and manage alerts, not to make them (user 2026-12-26): the board of what rings next (AlertBoard) and the received ones (GotList).
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import RoutineBuilder from '@/components/RoutineBuilder.tsx';
import RouteRoutineSheet from '@/components/alerts/RouteRoutineSheet.tsx';
import AlertBoard, { type Editing } from '@/components/alerts/AlertBoard.tsx';
import BoardBar from '@/components/alerts/BoardBar.tsx';
import GotList from '@/components/alerts/GotList.tsx';
import LoginCard from '@/components/alerts/LoginCard.tsx';
import ConfirmSheet from '@/components/ConfirmSheet.tsx';
import LoadError from '@/components/LoadError.tsx';
import { useMyAlerts } from '@/components/alerts/useMyAlerts.ts';
import { useNotifications } from '@/components/alerts/useNotifications.ts';
import { ampm, statusOf, subwayStatusOf, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import Sheet from '@/components/Sheet.tsx';
import AlertForm from '@/components/AlertForm.tsx';
import SubwayAlertSheet from '@/components/SubwayAlertSheet.tsx';
import { PassCard } from '@/components/PassGate.tsx';
import { buzz } from '@/lib/haptics.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { pollVisible } from '@/lib/poll.ts';
import { useNow } from '@/lib/use-now.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { rich, useT } from '@/lib/i18n/client.tsx';
import { useStopNames } from '@/lib/use-stop-names.ts';

export default function AlertsPage() {
  const t = useT();
  useStopNames();
  const m = useMyAlerts();
  const { me, sets, msg, setMsg } = m;
  const { items: got, reload } = useNotifications(!!me);
  const [routeRoutine, setRouteRoutine] = useState(false);
  const [making, setMaking] = useState<{ prefill?: SetLeg } | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const saved = () => { setEditing(null); setMaking(null); buzz(); m.load(); };
  const now = new Date(useNow(10_000)), today = kstNow(now).date;
  const rest = me?.pausedUntil && me.pausedUntil >= today ? me.pausedUntil : null; // 휴가 모드: only one-off alerts go out
  const ready = !!me && !!m.alerts && !!m.subAlerts;
  const watching = (m.alerts ?? []).some(a => statusOf(a, rest) === 'watching') || (m.subAlerts ?? []).some(a => subwayStatusOf(a, rest) === 'watching');

  // A ring moves its row to 받은 알림: looked for while one is watched, and on coming back to the page.
  useEffect(() => {
    if (!ready) return;
    let first = true; // just loaded
    return pollVisible(async () => {
      if (first) first = false; else await Promise.all([m.refresh(), reload()]);
      return watching ? 30_000 : null;
    });
  }, [ready, watching]); // eslint-disable-line react-hooks/exhaustive-deps -- both only fetch and set state

  // The home's "출퇴근 등록하기" comes with ?make=1: straight to making one.
  const canMake = ready && new Set(sets.legs.map(l => l.setNo)).size < sets.max;
  useEffect(() => {
    if (!canMake || !new URLSearchParams(location.search).has('make')) return;
    history.replaceState(history.state, '', location.pathname);
    setRouteRoutine(true);
  }, [canMake]);

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setMsg(null), 6000);
    return () => clearTimeout(timer);
  }, [msg, setMsg]);

  /** 5분 일찍 / 5분 늦게 on a regular subway alert: from the next ring on. */
  async function shift(a: SubwayAlertItem, by: 5 | -5) {
    const r = await fetch(`/api/subway/alerts/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shift: by }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) { setMsg(d?.error ?? t('alerts.err.update')); return null; }
    buzz(); m.refresh();
    return t('subway.lv.shifted', { time: ampm(d.startTime, t) });
  }

  return (
    <div className="page al">
      <section className={`al-top${me === null ? ' out' : ''}`}>
        {me ? <BoardBar until={rest} today={today} onVacation={m.pause} onMessage={setMsg} /> : <div className="al-bar"><h1>{t('tab.alerts')}</h1></div>}
        {me === null && <p className="al-next">{rich(t('alerts.heroOut'))}</p>}
        {ready && !m.failed && <AlertBoard m={m} pausedUntil={rest} now={now} onEdit={setEditing} onMake={() => setRouteRoutine(true)} />}
      </section>
      {m.failed ? <div className="al-sec"><LoadError what={t('alerts.err.load')} onRetry={m.load} /></div>
        : me === null ? <LoginCard /> : !ready ? <div className="skeleton al-skel" />
        : !!got?.length && <GotList items={got} subway={m.subAlerts!} today={today} onShift={shift} />}
      {routeRoutine && (
        <RouteRoutineSheet
          onPrefill={leg => { setRouteRoutine(false); setMaking({ prefill: leg }); }}
          onManual={() => { setRouteRoutine(false); setMaking({}); }}
          onClose={() => setRouteRoutine(false)}
        />
      )}
      {making && <RoutineBuilder prefill={making.prefill} onClose={() => setMaking(null)} onSaved={saved} />}
      {editing && 'bus' in editing && (
        <Sheet label={t('alerts.editTitle')} full onClose={() => setEditing(null)}>
          <AlertForm edit={editing.bus} onCancel={() => setEditing(null)} onSaved={saved} />
        </Sheet>
      )}
      {editing && 'subway' in editing && <SubwayAlertSheet edit={editing.subway} onClose={() => setEditing(null)} onSaved={saved} />}
      {editing && 'set' in editing && <RoutineBuilder edit={sets.legs.filter(l => l.setNo === editing.set)} onClose={() => setEditing(null)} onSaved={saved} />}
      {m.setToDelete !== null && <ConfirmSheet title={t('alerts.del.routineTitle')} lead={t('alerts.routine.confirmDelete')} icon={Trash2} go={t('alerts.del.go')}
        onGo={() => m.removeSet(m.setToDelete!)} onClose={() => m.setSetToDelete(null)} />}
      {m.passNext && (
        <Sheet label={t('alerts.pass.label')} fit onClose={() => m.setPassNext(null)}>
          <PassCard onPassed={() => { m.passNext?.(); m.setPassNext(null); }} onClose={() => m.setPassNext(null)} />
        </Sheet>
      )}
      {(msg || m.undo) && (
        <div className="snackbar" role="status">
          <span className="grow">{msg ?? m.undo!.label}</span>
          {msg ? m.upgrade && <UpgradeLink /> : <button onClick={m.restore}>{t('alerts.undo')}</button>}
        </div>
      )}
    </div>
  );
}
