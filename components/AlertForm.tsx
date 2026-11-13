'use client';
import { useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';

export const DAYS = ['월', '화', '수', '목', '금', '토', '일']; // bit i = 1 << i

type Props = { station: Station; arrival: Arrival; onCancel: () => void; onSaved: () => void };

export default function AlertForm({ station, arrival, onCancel, onSaved }: Props) {
  const [threshold, setThreshold] = useState<3 | 5>(3);
  const [days, setDays] = useState(127); // 매일, 사용자가 요일을 빼거나 추가
  const [startTime, setStart] = useState('07:30');
  const [endTime, setEnd] = useState('08:30');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (startTime >= endTime) return setError('시작 시각이 끝 시각보다 빨라야 해요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ region: station.region, stationId: station.id, stationName: station.name, routeId: arrival.routeId, routeName: arrival.routeName,
        staOrder: arrival.staOrder, threshold, days, startTime, endTime }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) return onSaved();
    setError((await r?.json().catch(() => null))?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <div>
      <h2>{arrival.routeName}번 알림</h2>
      <div className="muted">{station.name} · {arrival.routeDestName} 방면</div>

      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          {([3, 5] as const).map(n => (
            <button key={n} aria-pressed={threshold === n} onClick={() => setThreshold(n)}>{n}정거장 전</button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>요일</label>
        <div className="seg">
          {DAYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{d}</button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>시간대 (이 시간 동안만 확인해요)</label>
        <div className="times">
          <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label="시작 시각" />
          <span>~</span>
          <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label="끝 시각" />
        </div>
      </div>

      <p className="muted">시간대 안에서 처음 조건에 맞는 버스 하나만, 하루 한 번 카카오톡으로 알려드려요.</p>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onCancel} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? '저장 중…' : '알림 만들기'}</button>
      </div>
    </div>
  );
}
