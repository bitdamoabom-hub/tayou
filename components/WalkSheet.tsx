'use client';
// "집 앞까지 걸어서 N분": set per favorite stop, on this device only. Drives the hero's "지금 나가세요".
import { useState } from 'react';
import { favLabel, setWalkMin, type Favorite } from '@/lib/favorites.ts';
import Sheet from './Sheet.tsx';

const MIN = 1, MAX = 30;

export default function WalkSheet({ stop, initial, onClose }: { stop: Favorite; initial: number | null; onClose: () => void }) {
  const [n, setN] = useState(initial ?? 5);
  return (
    <Sheet label="걸음 시간" full onClose={onClose}>
      <h2>{favLabel(stop)}까지 걸어서</h2>
      <div className="muted">집이나 회사에서 이 정류장까지 걸리는 시간이에요. 이 기기에만 저장돼요.</div>
      <div className="stepper" role="group" aria-label="걷는 시간(분)">
        <button className="tap" onClick={() => setN(x => Math.max(MIN, x - 1))} disabled={n <= MIN} aria-label="1분 줄이기">−</button>
        <output aria-live="polite"><b>{n}</b>분</output>
        <button className="tap" onClick={() => setN(x => Math.min(MAX, x + 1))} disabled={n >= MAX} aria-label="1분 늘리기">+</button>
      </div>
      <div className="sheet-actions">
        {initial !== null && <button className="btn ghost" onClick={() => { setWalkMin(stop, null); onClose(); }}>지우기</button>}
        <button className="btn block" onClick={() => { setWalkMin(stop, n); onClose(); }}>저장</button>
      </div>
    </Sheet>
  );
}
