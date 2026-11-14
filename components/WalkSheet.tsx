'use client';
// "집 앞까지 걸어서 N분": set per favorite stop or station (saved to the account). Drives "지금 나가세요".
import { useState } from 'react';
import Sheet from './Sheet.tsx';

const MIN = 1, MAX = 30;

export default function WalkSheet({ label, initial, onSave, onClose }: { label: string; initial: number | null; onSave: (min: number | null) => void; onClose: () => void }) {
  const [n, setN] = useState(initial ?? 5);
  return (
    <Sheet label="걸음 시간" full onClose={onClose}>
      <h2>{label}까지 걸어서</h2>
      <div className="muted">집이나 회사에서 여기까지 걸리는 시간이에요.</div>
      <div className="stepper" role="group" aria-label="걷는 시간(분)">
        <button className="tap" onClick={() => setN(x => Math.max(MIN, x - 1))} disabled={n <= MIN} aria-label="1분 줄이기">−</button>
        <output aria-live="polite"><b>{n}</b>분</output>
        <button className="tap" onClick={() => setN(x => Math.min(MAX, x + 1))} disabled={n >= MAX} aria-label="1분 늘리기">+</button>
      </div>
      <div className="sheet-actions">
        {initial !== null && <button className="btn ghost" onClick={() => { onSave(null); onClose(); }}>지우기</button>}
        <button className="btn block" onClick={() => { onSave(n); onClose(); }}>저장</button>
      </div>
    </Sheet>
  );
}
