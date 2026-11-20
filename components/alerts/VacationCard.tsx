'use client';
// 휴가 모드: recurring alerts stay quiet through the chosen date (one-off alerts still go out).
import { useState } from 'react';
import { kstNow } from '@/lib/alert-logic.ts';

export default function VacationCard({ until, onChange }: { until: string | null; onChange: (d: string | null) => void }) {
  const today = kstNow(new Date()).date;
  const [date, setDate] = useState(today);
  if (until && until >= today) return (
    <div className="banner" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span className="grow">🏖️ <b>{Number(until.slice(5, 7))}월 {Number(until.slice(8))}일</b>까지 알림을 쉬어요.</span>
      <button className="btn ghost" onClick={() => onChange(null)}>다시 켜기</button>
    </div>
  );
  return (
    <details className="card" style={{ marginBottom: 12 }}>
      <summary>🏖️ 휴가 모드</summary>
      <p className="muted">정한 날까지 반복 알림을 모두 쉬어요. 한 번 알림은 그대로 와요.</p>
      <div className="times">
        <input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} aria-label="쉬는 마지막 날" />
        <span>까지</span>
        <button className="btn" onClick={() => onChange(date)} disabled={!date}>쉬기</button>
      </div>
    </details>
  );
}
