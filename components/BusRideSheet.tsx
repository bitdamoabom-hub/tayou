'use client';
// 버스 하차 알림: "탔어요" on a bus → pick the stop to get off at and when to be told. The subway's RideSheet for buses.
// Plan: docs/superpowers/plans/2026-11-19-alerts-hub-and-bus-ride.md §3
import { useEffect, useState } from 'react';
import { findMySeq, type RouteStop } from '@/lib/bus-position.ts';
import { once } from './BusView.tsx';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { BEFORE_TEXT } from './RideSheet.tsx';

export type BusRide = { routeId: string; routeName: string; plate: string; destName: string; before: 0 | 1 | 2 };
export type BusRideFor = { routeId: string; routeName: string; stationId: string; staOrder: number | null; plate?: string | null };

/** The bus I'm on now: null = none, undefined = logged out (or failed: no 탔어요 then). */
export const loadBusRide = (): Promise<BusRide | null | undefined> =>
  fetch('/api/bus/rides').then(r => (r.ok ? r.json() : null)).then(d => (d ? d.ride ?? null : undefined), () => undefined);
export const cancelBusRide = () => fetch('/api/bus/rides', { method: 'DELETE' }).catch(() => null);

type Props = { bus: BusRideFor; onClose: () => void; onSaved: (r: BusRide) => void };

export default function BusRideSheet({ bus, onClose, onSaved }: Props) {
  const [stops, setStops] = useState<RouteStop[] | null | undefined>(undefined);
  const [dest, setDest] = useState('');
  const [before, setBefore] = useState<0 | 1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { once<RouteStop[]>(`/api/routes/${bus.routeId}/stops`).then(setStops, () => setStops(null)); }, [bus.routeId]);
  const boardSeq = stops ? findMySeq(stops, bus.stationId, bus.staOrder) : null;
  const ahead = stops && boardSeq !== null ? stops.filter(s => s.seq > boardSeq) : [];

  async function save() {
    if (!dest || boardSeq === null) return setError('내릴 정류장을 골라 주세요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/bus/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routeId: bus.routeId, routeName: bus.routeName, boardSeq, destSeq: Number(dest), before, plate: bus.plate ?? undefined }),
    }).catch(() => null);
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok) return onSaved({ routeId: bus.routeId, routeName: bus.routeName, plate: d.plate, destName: d.destName, before });
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="버스 하차 알림 만들기" full onClose={onClose}>
      <h2>하차 알림</h2>
      <div className="muted">{bus.routeName}번{bus.plate ? ` · ${bus.plate.slice(-4)}` : ''} · {stops?.find(s => s.seq === boardSeq)?.name ?? ''}에서 탐</div>
      <div className="field rt-form">
        <label htmlFor="bus-ride-dest">어디서 내리세요?</label>
        {stops === undefined ? <div className="skeleton pick-skel" />
          : !ahead.length ? <p className="muted">이 버스가 가는 정류장을 찾지 못했어요.</p>
          : (
            <select id="bus-ride-dest" value={dest} onChange={e => setDest(e.target.value)}>
              <option value="" disabled>정류장 고르기</option>
              {ahead.map(s => <option key={s.seq} value={s.seq}>{s.name}</option>)}
            </select>
          )}
      </div>
      <div className="field">
        <label>언제 알려드릴까요?</label>
        <div className="seg">
          {([2, 1, 0] as const).map(b => <button key={b} aria-pressed={before === b} onClick={() => setBefore(b)}>{BEFORE_TEXT[b]}</button>)}
        </div>
        <p className="when-hint">{before === 0 ? '정류장에 닿을 때 보내요. 1분쯤 늦을 수 있어요.' : '그 정류장을 지나면 보내요. 버스 위치는 1분마다 확인해요.'}</p>
      </div>
      <p className="muted">알림을 보내면 끝나요. 3시간이 지나거나 버스 위치를 10분 넘게 놓치면 저절로 꺼져요. 지하철 하차 알림은 꺼져요.</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || !ahead.length} style={{ flex: 2 }}>{busy ? '저장 중…' : '하차 알림 켜기'}</button>
      </div>
    </Sheet>
  );
}

/** "🚌 광화문에서 내리기 · 721번 · 1정거장 전 알림 [그만]" while a bus ride is on. */
export function BusRideBanner({ ride, onCancel }: { ride: BusRide; onCancel: () => void }) {
  return (
    <div className="card ride-banner" role="status">
      <span className="grow">🚌 <b>{ride.destName}</b>에서 내리기 <span className="muted">· {ride.routeName}번 {ride.plate.slice(-4)} · {BEFORE_TEXT[ride.before]} 알림</span></span>
      <button className="pill tap-pill" onClick={onCancel}>그만</button>
    </div>
  );
}
