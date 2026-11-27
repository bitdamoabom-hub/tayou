'use client';
import { useState } from 'react';
import { LAST_MIN, type Arrival } from '@/lib/alert-logic.ts';
import type { Station } from './StationSheet.tsx';
import WhenField, { DEFAULT_WHEN, type When } from './WhenField.tsx';
import { stopsPace } from '@/lib/eta.ts';
import { sameStop, useFavorites } from '@/lib/favorites.ts';
import { DAY_KEYS, type AlertItem } from '@/lib/alerts-client.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import PushButton from './PushButton.tsx';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { track } from '@/lib/track.ts';
import PassGate from './PassGate.tsx';

// New: a stop and the bus picked there. Edit: one of my alerts (only its settings change; the bus and stop stay).
type Props = { onCancel: () => void; onSaved: () => void }
  & ({ station: Station; arrival: Arrival; kind?: 'arrival' | 'last'; edit?: undefined } | { edit: AlertItem; station?: undefined; arrival?: undefined; kind?: undefined });

export default function AlertForm({ station, arrival, kind: newKind = 'arrival', edit, onCancel, onSaved }: Props) {
  const t = useT();
  useStopNames();
  const kind = edit ? edit.kind : newKind;
  const last = kind === 'last';
  const [when, setWhen] = useState<When>(edit ? { threshold: edit.threshold, leadMin: edit.lead_min, minSeats: edit.min_seats } : DEFAULT_WHEN);
  const stop = edit ? { region: edit.region, id: edit.station_id } : station!;
  const walkMin = useFavorites()?.find(f => sameStop(f, stop))?.walkMin ?? null;
  const [days, setDays] = useState(edit?.days ?? 127); // 매일, 사용자가 요일을 빼거나 추가
  const [startTime, setStart] = useState(edit?.start_time ?? (last ? '21:00' : '07:30'));
  const [endTime, setEnd] = useState(edit?.end_time ?? (last ? '23:59' : '08:30'));
  const [skipHolidays, setSkipHolidays] = useState(edit?.skip_holidays ?? true);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const settings = { ...when, days, startTime, endTime, skipHolidays };

  async function save() {
    if (startTime >= endTime) return setError(t('alerts.form.timeOrder'));
    setBusy(true); setError(null);
    const r = await (edit
      ? fetch(`/api/alerts/${edit.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
      : fetch('/api/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region: station!.region, stationId: station!.id, stationName: station!.name, routeId: arrival!.routeId, routeName: arrival!.routeName,
          staOrder: arrival!.staOrder, ...settings, kind }),
      })).catch(() => null);
    setBusy(false);
    if (r?.ok && !edit) track('alert_create', { mode: 'bus', kind });
    if (r?.ok) return onSaved();
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? t('alerts.err.saveRetry'));
    setUpgrade(d?.upgrade === true);
  }

  return (
    <PassGate onClose={onCancel} skip={!!edit}>
    <div>
      <h2>{t(last ? (edit ? 'alerts.form.titleLastEdit' : 'alerts.form.titleLast') : edit ? 'alerts.form.titleEdit' : 'alerts.form.title', { name: edit ? edit.route_name : arrival!.routeName })}</h2>
      <div className="muted">{edit ? stopLabel(edit.station_name) : `${stopLabel(station!.name)} · ${t('alerts.toward', { name: stopLabel(arrival!.routeDestName) })}`}</div>

      {last
        ? <p className="muted">{t('alerts.form.lastNote', { n: LAST_MIN })}</p>
        : <WhenField value={when} onChange={setWhen} seats={edit ? edit.min_seats !== null : arrival!.remainSeatCnt1 !== null && arrival!.remainSeatCnt1 >= 0}
          pace={edit ? stopsPace(null, null) : stopsPace(arrival!.predictTimeSec1, arrival!.locationNo1)} walkMin={walkMin} />}

      <div className="field">
        <label>{t('alerts.form.days')}</label>
        <div className="seg">
          {DAY_KEYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{t(d)}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={skipHolidays} onChange={e => setSkipHolidays(e.target.checked)} /> {t('alerts.skipHolidays')}</label>
      </div>

      <div className="field">
        <label>{t('alerts.form.window')}</label>
        <div className="times">
          <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label={t('alerts.startTime')} />
          <span>~</span>
          <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label={t('alerts.endTime')} />
        </div>
      </div>

      <p className="muted">{t('alerts.form.note')}</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onCancel} style={{ flex: 1 }}>{t('alerts.cancel')}</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>{busy ? t('alerts.saving') : edit ? t('alerts.save') : t('alerts.form.create')}</button>
      </div>
    </div>
    </PassGate>
  );
}
