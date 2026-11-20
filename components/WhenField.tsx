'use client';
import { MAX_STOPS, MIN_STOPS } from '@/lib/alert-logic.ts';
import { etaBand, rangeText, recommendStops } from '@/lib/eta.ts';
import { Footprints, MapPin } from 'lucide-react';

// "언제 알려드릴까요?": N stops before (3~10), or "걸어서 N분" (time to walk to the stop); seat condition when the bus reports seats.
export type When = { threshold: number; leadMin: number | null; minSeats: number | null };
export const DEFAULT_WHEN: When = { threshold: 3, leadMin: null, minSeats: null };

const SEATS = [null, 1, 5, 10] as const;

type Props = {
  value: When; onChange: (w: When) => void; seats: boolean;
  /** Seconds per stop for this route now (lib/eta.ts stopsPace) and the stop's saved walk time: turn "N정거장 전" into minutes. */
  pace: { pace: number; estimated: boolean }; walkMin: number | null;
};

export default function WhenField({ value, onChange, seats, pace, walkMin }: Props) {
  const set = (p: Partial<When>) => onChange({ ...value, ...p });
  const n = value.threshold;
  const rec = walkMin ? recommendStops(pace.pace, walkMin * 60) : null;
  return (
    <>
      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          <button aria-pressed={!value.leadMin} onClick={() => set({ leadMin: null })}><MapPin size={15} aria-hidden /> 정거장 전</button>
          <button aria-pressed={!!value.leadMin} onClick={() => set({ leadMin: value.leadMin ?? 5 })}><Footprints size={15} aria-hidden /> 나갈 시간</button>
        </div>
        {value.leadMin === null && (
          <div className="stepper" role="group" aria-label="몇 정거장 전">
            <button className="tap" onClick={() => set({ threshold: Math.max(MIN_STOPS, value.threshold - 1) })} disabled={value.threshold <= MIN_STOPS} aria-label="한 정거장 줄이기">−</button>
            <output aria-live="polite"><b>{value.threshold}</b>정거장 전</output>
            <button className="tap" onClick={() => set({ threshold: Math.min(MAX_STOPS, value.threshold + 1) })} disabled={value.threshold >= MAX_STOPS} aria-label="한 정거장 늘리기">+</button>
          </div>
        )}
        {value.leadMin === null && (
          <p className="when-hint">
            {n}정거장 전 ≈ 약 {Math.max(1, Math.round((n * pace.pace) / 60))}분 전 알림 · 버스에 따라 {rangeText(etaBand(n * pace.pace, null)!).replace('보통 ', '')}
            {pace.estimated ? ' (평균 기준)' : ''}
            {rec !== null && (
              <span className="rec">
                <span>걸어서 {walkMin}분이면 <b>{rec}정거장 전</b>을 추천해요</span>
                {rec !== n && <button className="pill tap-pill on" onClick={() => set({ threshold: rec })}>추천값으로</button>}
              </span>
            )}
          </p>
        )}
        {value.leadMin !== null && (
          <div className="times" style={{ marginTop: 8 }}>
            <span>정류장까지 걸어서</span>
            <input type="number" inputMode="numeric" min={1} max={30} value={value.leadMin} aria-label="걷는 시간(분)" style={{ width: 72 }}
              onChange={e => set({ leadMin: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} />
            <span>분 → 그때 &quot;지금 나가세요&quot;</span>
          </div>
        )}
        {value.leadMin !== null && <p className="when-hint">버스가 빨리 오면 1~2분 일찍, 늦으면 조금 늦게 알림이 갈 수 있어요.</p>}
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
