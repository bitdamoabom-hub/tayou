'use client';
import { MAX_STOPS, MIN_STOPS } from '@/lib/alert-logic.ts';

// "언제 알려드릴까요?": N stops before (3~10), or "걸어서 N분" (time to walk to the stop); seat condition when the bus reports seats.
export type When = { threshold: number; leadMin: number | null; minSeats: number | null };
export const DEFAULT_WHEN: When = { threshold: 3, leadMin: null, minSeats: null };

const SEATS = [null, 1, 5, 10] as const;

export default function WhenField({ value, onChange, seats }: { value: When; onChange: (w: When) => void; seats: boolean }) {
  const set = (p: Partial<When>) => onChange({ ...value, ...p });
  return (
    <>
      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          <button aria-pressed={!value.leadMin} onClick={() => set({ leadMin: null })}>🚏 정거장 전</button>
          <button aria-pressed={!!value.leadMin} onClick={() => set({ leadMin: value.leadMin ?? 5 })}>🚶 나갈 시간</button>
        </div>
        {value.leadMin === null && (
          <div className="stepper" role="group" aria-label="몇 정거장 전">
            <button className="tap" onClick={() => set({ threshold: Math.max(MIN_STOPS, value.threshold - 1) })} disabled={value.threshold <= MIN_STOPS} aria-label="한 정거장 줄이기">−</button>
            <output aria-live="polite"><b>{value.threshold}</b>정거장 전</output>
            <button className="tap" onClick={() => set({ threshold: Math.min(MAX_STOPS, value.threshold + 1) })} disabled={value.threshold >= MAX_STOPS} aria-label="한 정거장 늘리기">+</button>
          </div>
        )}
        {value.leadMin !== null && (
          <div className="times" style={{ marginTop: 8 }}>
            <span>정류장까지 걸어서</span>
            <input type="number" inputMode="numeric" min={1} max={30} value={value.leadMin} aria-label="걷는 시간(분)" style={{ width: 72 }}
              onChange={e => set({ leadMin: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} />
            <span>분 → 그때 &quot;지금 나가세요&quot;</span>
          </div>
        )}
      </div>
      {seats && (
        <div className="field">
          <label>좌석</label>
          <div className="seg">
            {SEATS.map(n => <button key={n ?? 0} aria-pressed={value.minSeats === n} onClick={() => set({ minSeats: n })}>{n ? `${n}석 이상` : '상관없음'}</button>)}
          </div>
        </div>
      )}
    </>
  );
}
