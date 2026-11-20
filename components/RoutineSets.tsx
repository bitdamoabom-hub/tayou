'use client';
// 알림 탭 (launch switch on): my commute sets, each 출근 + 퇴근 with 오늘만 쉬기 and 삭제; a lock card for free users.
import type { SetLeg } from '@/lib/routine-set.ts';
import { dayText } from '@/lib/alerts-client.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { ROUTINE_SETS } from '@/lib/plan.ts';
import { buzz } from '@/lib/haptics.ts';
import UpgradeLink from './UpgradeLink.tsx';
import { legEmoji, legPlace } from '@/lib/alerts-summary.ts';

type Props = { legs: SetLeg[]; max: number; onMake: () => void; onChange: () => void; onError: (m: string) => void };

export default function RoutineSets({ legs, max, onMake, onChange, onError }: Props) {
  const today = kstNow(new Date()).date;
  if (!max) return (
    <div className="card rs-lock">
      <div className="rs-lock-h"><span className="pick-ico" aria-hidden>🗓️</span>
        <div className="grow"><b>출퇴근 루틴</b><div className="muted">구독하면 출근·퇴근 {ROUTINE_SETS.paid}세트 · 나갈 때 알려 드려요</div></div></div>
      <UpgradeLink />
    </div>
  );
  const sets = ([1, 2] as const).map(n => legs.filter(l => l.setNo === n)).filter(g => g.length);

  async function call(no: number, init: RequestInit, fail: string) {
    const r = await fetch(`/api/routines/sets/${no}`, init).catch(() => null);
    if (!r?.ok) onError(fail);
    buzz(); onChange();
  }
  const pause = (no: number, on: boolean) => call(no, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pause: on }) }, '바꾸지 못했어요.');
  const remove = (no: number) => { if (confirm('이 출퇴근 루틴과 알림을 지울까요?')) call(no, { method: 'DELETE' }, '삭제하지 못했어요.'); };

  return (
    <>
      {!sets.length && (
        <div className="card rs-lock">
          <div className="rs-lock-h"><span className="pick-ico" aria-hidden>🗓️</span>
            <div className="grow"><b>출퇴근 루틴</b><div className="muted">매일 타는 버스·지하철을 정해 두면 그 시간에 나갈 때를 알려 드려요.</div></div></div>
          <button className="btn block" onClick={onMake}>루틴 만들기</button>
        </div>
      )}
      {sets.map(g => {
        const no = g[0].setNo, paused = g.every(l => l.pausedOn === today);
        return (
          <section key={no} className="card rs">
            <div className="rs-h"><b>출퇴근 {sets.length > 1 ? no : ''}</b><span className={`pill${paused ? '' : ' on'}`}>{paused ? '오늘 쉬어요' : '켜짐'}</span></div>
            {g.map(l => (
              <div key={l.id} className="rs-leg">
                <span className="rs-e" aria-hidden>{legEmoji(l)}</span>
                <div className="grow">
                  <div><b>{l.label}</b> <span className="muted">{dayText(l.days)} {l.startTime}–{l.endTime}{l.skipHolidays ? ' · 공휴일 쉼' : ''}</span></div>
                  <div className="rs-what">{legPlace(l)} · 걸어서 {l.walkMin}분</div>
                </div>
              </div>
            ))}
            <ul className="rs-chk">
              <li>나갈 때 알려 드려요</li>
              {g.some(l => l.kind === 'subway') && <li>지하철 지연·무정차가 있으면 미리 알려 드려요</li>}
              <li>이 시간엔 홈 카드가 이 정류장·역으로 바뀌어요</li>
            </ul>
            <div className="rs-foot">
              <button className="link-btn" onClick={() => pause(no, !paused)}>{paused ? '다시 켜기' : '오늘만 쉬기'}</button>
              <button className="link-btn" onClick={() => remove(no)}>삭제</button>
            </div>
          </section>
        );
      })}
      {!!sets.length && sets.length < max && <button className="btn ghost block" onClick={onMake}>＋ 출퇴근 루틴 하나 더</button>}
    </>
  );
}
