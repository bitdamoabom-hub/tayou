'use client';
import { useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';
import WhenField, { DEFAULT_WHEN } from './WhenField.tsx';
import { stopsPace } from '@/lib/eta.ts';
import { sameStop, useFavorites } from '@/lib/favorites.ts';
import Sheet from './Sheet.tsx';
import PassGate from './PassGate.tsx';
import PushButton from './PushButton.tsx';
import { usePush } from './usePush.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { Bell } from 'lucide-react';
import { track } from '@/lib/track.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import type { Tr } from '@/lib/i18n/index.ts';
import Tick from './Tick.tsx';

const mins = (sec: number | null, t: Tr) => (sec === null ? t('alerts.once.noInfo') : sec < 60 ? t('alerts.once.soon') : t('alerts.min', { n: Math.round(sec / 60) }));

type Props = { station: Station; arrivals: Arrival[]; initial?: Arrival | null; onClose: () => void; onSaved: (message: string) => void };

/** "다음 버스 한 번만 알려줘": pick a bus at this stop (initial = the one tapped); the server makes a one-off alert for ONCE_MIN minutes. */
export default function OnceSheet({ station, arrivals, initial, onClose, onSaved }: Props) {
  const t = useT();
  useStopNames();
  const [pick, setPick] = useState<Arrival | null>(initial ?? arrivals[0] ?? null);
  const [when, setWhen] = useState(DEFAULT_WHEN);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const walkMin = useFavorites()?.find(f => sameStop(f, station))?.walkMin ?? null;
  const push = usePush();

  async function save() {
    if (!pick) return;
    setBusy(true); setError(null);
    if (push.state === 'off') await push.enable();
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: station.region, stationId: station.id, stationName: station.name,
        routeId: pick.routeId, routeName: pick.routeName, staOrder: pick.staOrder, ...when }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (r?.ok) track('alert_create', { mode: 'bus', kind: 'once' });
    if (r?.ok) return onSaved(when.leadMin ? t('alerts.once.savedLeave', { name: pick.routeName, time: d.endTime })
      : t('alerts.once.savedStops', { name: pick.routeName, n: when.threshold, time: d.endTime }));
    setError(d?.error ?? t('alerts.err.createRetry'));
    setUpgrade(d?.upgrade === true);
  }

  return (
    <Sheet label={t('alerts.once.label')} full onClose={onClose}>
      <PassGate onClose={onClose}>
      <h2>{t('alerts.once.title')}</h2>
      <div className="muted">{station.name} · {t('alerts.once.desc')}</div>
      <div style={{ display: 'grid', gap: 8, marginTop: 12 }}><PushButton quiet /></div>

      <WhenField value={when} onChange={setWhen} seats={!!pick && station.region === 'gg' && pick.remainSeatCnt1 !== null && pick.remainSeatCnt1 >= 0 /* the Worker sees no seats at a Seoul stop */}
        pace={stopsPace(pick?.predictTimeSec1 ?? null, pick?.locationNo1 ?? null)} walkMin={walkMin} />

      <div className="field" role="radiogroup" aria-label={t('alerts.bus')}>
        {arrivals.length === 0 && <p className="muted">{t('alerts.once.none')}</p>}
        {arrivals.map(a => (
          <button key={`${a.routeId}-${a.staOrder}`} role="radio" aria-checked={pick === a} className="once-row" onClick={() => setPick(a)}>
            <span className="route">{a.routeName}</span>
            <span className="grow muted">{t('alerts.toward', { name: stopLabel(a.routeDestName) })}</span>
            <span className="eta"><Tick>{mins(a.predictTimeSec1, t)}</Tick></span>
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{t('alerts.cancel')}</button>
        <button className="btn" onClick={save} disabled={busy || !pick} style={{ flex: 2 }}>{busy ? t('alerts.creating') : <><Bell size={16} aria-hidden /> {t('alerts.once.go')}</>}</button>
      </div>
      </PassGate>
    </Sheet>
  );
}
