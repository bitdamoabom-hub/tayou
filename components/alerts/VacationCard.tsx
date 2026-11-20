'use client';
// 휴가 모드 at the bottom of the 알림 tab: recurring alerts stay quiet through the chosen date (one-off alerts still go out).
import { useState } from 'react';
import { ChevronRight, TreePalm } from 'lucide-react';
import { kstNow } from '@/lib/alert-logic.ts';

export default function VacationCard({ until, onChange }: { until: string | null; onChange: (d: string | null) => void }) {
  const today = kstNow(new Date()).date;
  const [date, setDate] = useState(today);
  const [open, setOpen] = useState(false);
  if (until && until >= today) return (
    <div className="al-foot">
      <span className="al-fic vac"><TreePalm size={15} aria-hidden /></span>
      <span className="grow"><b>{Number(until.slice(5, 7))}월 {Number(until.slice(8))}일</b>까지 알림을 쉬어요</span>
      <button className="link-btn al-link" onClick={() => onChange(null)}>다시 켜기</button>
    </div>
  );
  return (
    <>
      <button className="al-foot" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="al-fic vac"><TreePalm size={15} aria-hidden /></span> 휴가 모드 · 정한 날까지 반복 알림 쉬기<ChevronRight className={`al-chev${open ? ' open' : ''}`} size={16} aria-hidden />
      </button>
      {open && (
        <div className="al-vac">
          <input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} aria-label="쉬는 마지막 날" />
          <span>까지</span>
          <button className="btn" onClick={() => onChange(date)} disabled={!date}>쉬기</button>
        </div>
      )}
    </>
  );
}
