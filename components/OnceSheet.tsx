'use client';
import { useEffect, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';

const mins = (sec: number | null) => (sec === null ? '정보 없음' : sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);

type Props = { station: Station; arrivals: Arrival[]; onClose: () => void; onSaved: (message: string) => void };

/** "다음 버스 한 번만 알려줘": pick a bus at this stop; the server makes a one-off alert for the next hour. */
export default function OnceSheet({ station, arrivals, onClose, onSaved }: Props) {
  const [pick, setPick] = useState<Arrival | null>(arrivals[0] ?? null);
  const [threshold, setThreshold] = useState<3 | 5>(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushOff, setPushOff] = useState(false);

  useEffect(() => { setPushOff('Notification' in window && Notification.permission !== 'granted'); }, []);

  async function save() {
    if (!pick) return;
    setBusy(true); setError(null);
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: station.region, stationId: station.id, stationName: station.name,
        routeId: pick.routeId, routeName: pick.routeName, staOrder: pick.staOrder, threshold }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (r?.ok) return onSaved(`${pick.routeName}번이 ${threshold}정거장 전에 오면 알려드릴게요 (${d.endTime}까지)`);
    setError(d?.error ?? '만들지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <section className="sheet" role="dialog" aria-label="다음 버스 한 번만 알려줘">
        <div className="grip" />
        <h2>어떤 버스를 기다려요?</h2>
        <div className="muted">{station.name} · 지금부터 1시간 동안 한 번만 알려드려요</div>
        {pushOff && <div className="banner" style={{ marginTop: 12 }}>휴대폰 알림이 꺼져 있어요. <a href="/me"><b>내 정보</b></a>에서 켜야 잠금화면에 떠요.</div>}

        <div className="field">
          <label>언제 알려드릴까요?</label>
          <div className="seg">
            {([3, 5] as const).map(n => <button key={n} aria-pressed={threshold === n} onClick={() => setThreshold(n)}>{n}정거장 전</button>)}
          </div>
        </div>

        <div className="field" role="radiogroup" aria-label="버스">
          {arrivals.length === 0 && <p className="muted">지금 이 정류장에 오는 버스 정보가 없어요.</p>}
          {arrivals.map(a => (
            <button key={`${a.routeId}-${a.staOrder}`} role="radio" aria-checked={pick === a} className="once-row" onClick={() => setPick(a)}>
              <span className="route">{a.routeName}</span>
              <span className="grow muted">{a.routeDestName} 방면</span>
              <span className="eta">{mins(a.predictTimeSec1)}</span>
            </button>
          ))}
        </div>

        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
          <button className="btn" onClick={save} disabled={busy || !pick} style={{ flex: 2 }}>{busy ? '만드는 중…' : '🔔 알려줘'}</button>
        </div>
      </section>
    </>
  );
}
