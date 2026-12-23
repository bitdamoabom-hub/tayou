'use client';
// 알림 tab › 출퇴근 루틴: [루틴 만들기] when there's none, each set's 출근·퇴근 in short with 오늘만 쉬기, 수정 and 삭제, a lock card for free users.
import { AlarmClock, Lock } from 'lucide-react';
import { forgetMyRoutines } from '@/lib/routine.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { dayText } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { ROUTINE_SETS } from '@/lib/plan.ts';
import { buzz } from '@/lib/haptics.ts';
import UpgradeLink from './UpgradeLink.tsx';
import { legName, legWhat, legWhere } from '@/lib/alerts-summary.ts';
import { transferWhat } from '@/lib/routine-transfer.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';

type Props = { legs: SetLeg[]; max: number; onMake: () => void; onEdit: (no: number) => void; onChange: () => void; onError: (m: string) => void; soon?: { id: string; now: boolean } };

export default function RoutineSets({ legs, max, soon, onMake, onEdit, onChange, onError }: Props) {
  const t = useT();
  const lang = useLang();
  const today = kstNow(new Date()).date;
  if (!max) return (
    <div className="al-make">
      <Lock size={22} aria-hidden />
      <span className="al-tx"><small>{t('alerts.routine.locked', { n: ROUTINE_SETS.paid })}</small></span>
      <UpgradeLink />
    </div>
  );
  const sets = [...new Set(legs.map(l => l.setNo))].sort((a, b) => a - b).map(n => legs.filter(l => l.setNo === n));

  async function call(no: number, init: RequestInit, fail: string) {
    const r = await fetch(`/api/routines/sets/${no}`, init).catch(() => null);
    forgetMyRoutines(); // 탔어요 reads them fresh
    if (!r?.ok) onError(fail);
    buzz(); onChange();
  }
  const pause = (no: number, on: boolean) => call(no, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pause: on }) }, t('alerts.err.change'));
  const remove = (no: number) => { if (confirm(t('alerts.routine.confirmDelete'))) call(no, { method: 'DELETE' }, t('alerts.err.delete')); };

  if (!sets.length) return (
    <div className="al-make">
      <AlarmClock size={22} aria-hidden />
      <span className="al-tx"><small>{t('alerts.routine.emptyDesc')}</small></span>
      <button className="btn al-make-btn" onClick={onMake}>{t('alerts.routine.make')}</button>
    </div>
  );
  return (
    <>
      {sets.map((g, i) => {
        const no = g[0].setNo, paused = g.every(l => l.pausedOn === today);
        return (
          <section key={no} className="al-card al-set">
            {(sets.length > 1 || paused) && <div className="al-set-h">{sets.length > 1 && <b>{t('alerts.routine.setN', { n: i + 1 })}</b>}{paused && <span className="pill">{t('alerts.routine.restToday')}</span>}</div>}
            {g.map(l => (
              <div key={l.id} className="al-set-leg">
                <span className="al-leg">{legName(l, t)}</span>
                <span className="al-leg-tx">
                  <b>{l.startTime}–{l.endTime}</b> {dayText(l.days, t)}
                  {soon?.id === l.id && !paused && <span className="pill on">{t(soon.now ? 'alerts.today.now' : 'alerts.leg.next')}</span>}
                  <small>{legWhat(l, t)}, {legWhere(l, t)}</small>
                  {l.walkMin ? <small>{t('alerts.when.walk', { n: l.walkMin })}</small> : null}
                  {l.transfer && <small className="al-xfer">{t('alerts.routine.xfer', { off: stopLabel(l.transfer.off.name), what: transferWhat(l.transfer.next, t, lang) })}</small>}
                </span>
              </div>
            ))}
            <div className="al-set-foot">
              <button className="link-btn" onClick={() => pause(no, !paused)}>{paused ? t('alerts.turnOn') : t('alerts.routine.skipToday')}</button>
              <button className="link-btn" onClick={() => onEdit(no)}>{t('alerts.edit')}</button>
              <button className="link-btn" onClick={() => remove(no)}>{t('alerts.delete')}</button>
            </div>
          </section>
        );
      })}
      {sets.length < max && <button className="btn ghost block al-more-set" onClick={onMake}>{t('alerts.routine.addMore')}</button>}
    </>
  );
}
