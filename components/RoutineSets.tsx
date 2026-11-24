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
import { legWhat } from '@/lib/alerts-summary.ts';
import { transferWhat } from '@/lib/routine-transfer.ts';

type Props = { legs: SetLeg[]; max: number; onMake: () => void; onEdit: (no: number) => void; onChange: () => void; onError: (m: string) => void };

export default function RoutineSets({ legs, max, onMake, onEdit, onChange, onError }: Props) {
  const today = kstNow(new Date()).date;
  if (!max) return (
    <div className="al-make">
      <span className="al-ic routine"><Lock size={20} aria-hidden /></span>
      <span className="al-tx"><b>출퇴근 루틴</b><small>구독하면 쓸 수 있어요 · 출근·퇴근 {ROUTINE_SETS.paid}세트, 나갈 때 알려 드려요</small></span>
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
  const pause = (no: number, on: boolean) => call(no, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pause: on }) }, '바꾸지 못했어요.');
  const remove = (no: number) => { if (confirm('이 출퇴근 루틴과 알림을 지울까요?')) call(no, { method: 'DELETE' }, '삭제하지 못했어요.'); };

  if (!sets.length) return (
    <div className="al-make">
      <span className="al-ic routine"><AlarmClock size={20} aria-hidden /></span>
      <span className="al-tx"><b>출퇴근 루틴</b><small>매일 타는 버스·지하철을 정해 두면 그 시간에 나갈 때를 알려 드려요</small></span>
      <button className="btn al-make-btn" onClick={onMake}>루틴 만들기</button>
    </div>
  );
  return (
    <>
      {sets.map((g, i) => {
        const no = g[0].setNo, paused = g.every(l => l.pausedOn === today);
        return (
          <section key={no} className="al-card al-set">
            <div className="al-set-h"><b>출퇴근{sets.length > 1 ? ` ${i + 1}` : ''}</b><span className={`pill${paused ? '' : ' on'}`}>{paused ? '오늘 쉬어요' : '켜짐'}</span></div>
            {g.map(l => (
              <div key={l.id} className="al-set-leg">
                <b>{l.label}</b><span>{dayText(l.days)} {l.startTime}–{l.endTime} · {legWhat(l)} · 걸어서 {l.walkMin}분
                  {l.transfer && <> · <span className="al-xfer">환승 {l.transfer.off.name} → {transferWhat(l.transfer.next)}</span></>}</span>
              </div>
            ))}
            <div className="al-set-foot">
              <button className="link-btn" onClick={() => pause(no, !paused)}>{paused ? '다시 켜기' : '오늘만 쉬기'}</button>
              <button className="link-btn" onClick={() => onEdit(no)}>수정</button>
              <button className="link-btn" onClick={() => remove(no)}>삭제</button>
            </div>
          </section>
        );
      })}
      {sets.length < max && <button className="btn ghost block al-more-set" onClick={onMake}>＋ 출퇴근 루틴 하나 더</button>}
    </>
  );
}
