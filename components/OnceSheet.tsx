'use client';
import { useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';
import WhenField, { DEFAULT_WHEN } from './WhenField.tsx';
import { stopsPace } from '@/lib/eta.ts';
import { sameStop, useFavorites } from '@/lib/favorites.ts';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { Bell } from 'lucide-react';
import { track } from '@/lib/track.ts';

const mins = (sec: number | null) => (sec === null ? '정보 없음' : sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);

type Props = { station: Station; arrivals: Arrival[]; onClose: () => void; onSaved: (message: string) => void };

/** "다음 버스 한 번만 알려줘": pick a bus at this stop; the server makes a one-off alert for the next hour. */
export default function OnceSheet({ station, arrivals, onClose, onSaved }: Props) {
  const [pick, setPick] = useState<Arrival | null>(arrivals[0] ?? null);
  const [when, setWhen] = useState(DEFAULT_WHEN);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const walkMin = useFavorites()?.find(f => sameStop(f, station))?.walkMin ?? null;

  async function save() {
    if (!pick) return;
    setBusy(true); setError(null);
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: station.region, stationId: station.id, stationName: station.name,
        routeId: pick.routeId, routeName: pick.routeName, staOrder: pick.staOrder, ...when }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (r?.ok) track('alert_create', { mode: 'bus', kind: 'once' });
    if (r?.ok) return onSaved(when.leadMin ? `${pick.routeName}번, 나갈 시간이 되면 알려드릴게요 (${d.endTime}까지)` : `${pick.routeName}번이 ${when.threshold}정거장 전에 오면 알려드릴게요 (${d.endTime}까지)`);
    setError(d?.error ?? '만들지 못했어요. 잠시 후 다시 시도해 주세요.');
    setUpgrade(d?.upgrade === true);
  }

  return (
    <Sheet label="다음 버스 한 번만 알려줘" full onClose={onClose}>
      <h2>어떤 버스를 기다려요?</h2>
      <div className="muted">{station.name} · 지금부터 1시간 동안 한 번만 알려드려요</div>
      <div style={{ display: 'grid', gap: 8, marginTop: 12 }}><PushButton quiet /></div>

      <WhenField value={when} onChange={setWhen} seats={!!pick && pick.remainSeatCnt1 !== null && pick.remainSeatCnt1 >= 0}
        pace={stopsPace(pick?.predictTimeSec1 ?? null, pick?.locationNo1 ?? null)} walkMin={walkMin} />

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
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={save} disabled={busy || !pick} style={{ flex: 2 }}>{busy ? '만드는 중…' : <><Bell size={16} aria-hidden /> 알려줘</>}</button>
      </div>
    </Sheet>
  );
}
