'use client';
// "언제 알려드릴까요?": 3/5 stops before, or "걸어서 N분" (time to walk to the stop); seat condition when the bus reports seats.
export type When = { threshold: 3 | 5; leadMin: number | null; minSeats: number | null };
export const DEFAULT_WHEN: When = { threshold: 3, leadMin: null, minSeats: null };

const SEATS = [null, 1, 5, 10] as const;

export default function WhenField({ value, onChange, seats }: { value: When; onChange: (w: When) => void; seats: boolean }) {
  const set = (p: Partial<When>) => onChange({ ...value, ...p });
  return (
    <>
      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          {([3, 5] as const).map(n => (
            <button key={n} aria-pressed={!value.leadMin && value.threshold === n} onClick={() => set({ threshold: n, leadMin: null })}>{n}정거장 전</button>
          ))}
          <button aria-pressed={!!value.leadMin} onClick={() => set({ leadMin: value.leadMin ?? 5 })}>🚶 나갈 시간</button>
        </div>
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
