'use client';
import { useMemo, useState } from 'react';
import { LAST_MIN, type Arrival } from '@/lib/alert-logic.ts';
import { buildAlertSummary, DAY_PRESETS, dayPresetOf, onceEndTime, smartWindow, TIME_PRESET_RANGE, timePresetOf, type DayPreset, type TimePreset } from '@/lib/alert-presets.ts';
import type { Station } from './StationSheet.tsx';
import WhenField, { DEFAULT_WHEN, type When } from './WhenField.tsx';
import { stopsPace } from '@/lib/eta.ts';
import { sameStop, useFavorites } from '@/lib/favorites.ts';
import { DAY_KEYS, type AlertItem } from '@/lib/alerts-client.ts';
import { distM } from '@/lib/geo.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import PushButton from './PushButton.tsx';
import { usePush } from './usePush.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { track } from '@/lib/track.ts';
import PassGate from './PassGate.tsx';
import { Bell, Sparkles } from 'lucide-react';

// New: a stop and the bus picked there. Edit: one of my alerts (only its settings change; the bus and stop stay).
type Props = { onCancel: () => void; onSaved: () => void; initialOnce?: boolean }
  & ({ station: Station; arrival: Arrival; kind?: 'arrival' | 'last'; edit?: undefined } | { edit: AlertItem; station?: undefined; arrival?: undefined; kind?: undefined });

export default function AlertForm({ station, arrival, kind: newKind = 'arrival', edit, initialOnce = false, onCancel, onSaved }: Props) {
  const t = useT();
  useStopNames();
  const kind = edit ? edit.kind : newKind;
  const last = kind === 'last';
  const def = useMemo(() => smartWindow(new Date(), kind), [kind]);
  const onceUntil = useMemo(() => onceEndTime(new Date()), []);
  const canOnce = !edit && !last && !!onceUntil;
  const [once, setOnce] = useState(canOnce && initialOnce);
  const [when, setWhen] = useState<When>(edit ? { threshold: edit.threshold, leadMin: edit.lead_min, minSeats: edit.min_seats } : DEFAULT_WHEN);
  const stop = edit ? { region: edit.region, id: edit.station_id } : station!;
  const favWalk = useFavorites()?.find(f => sameStop(f, stop))?.walkMin ?? null;
  const geo = useGeo();
  const gpsWalk = useMemo(() => {
    if (favWalk !== null || !station || !geo.pos) return null;
    const d = distM(geo.pos, station);
    return d <= 2000 ? walkMinFromDist(d, false) : null;
  }, [favWalk, station, geo.pos]);
  const walkMin = favWalk ?? gpsWalk;
  const [days, setDays] = useState(edit?.days ?? def.days);
  const [startTime, setStart] = useState(edit?.start_time ?? def.startTime);
  const [endTime, setEnd] = useState(edit?.end_time ?? def.endTime);
  const [skipHolidays, setSkipHolidays] = useState(edit?.skip_holidays ?? true);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const push = usePush();
  const routeName = edit ? edit.route_name : arrival!.routeName;
  const settings = { ...when, days, startTime, endTime, skipHolidays };

  const activeTimePreset = timePresetOf(startTime, endTime, once);
  const activeDayPreset = dayPresetOf(days);

  function pickTimePreset(p: TimePreset) {
    setError(null);
    if (p === 'once') { setOnce(true); return; }
    setOnce(false);
    if (p === 'commute' || p === 'leave') {
      setStart(TIME_PRESET_RANGE[p].startTime);
      setEnd(TIME_PRESET_RANGE[p].endTime);
      if (days === 96) setDays(31);
    }
  }

  function pickDayPreset(p: DayPreset) {
    setDays(DAY_PRESETS[p]);
    if (p === 'weekends') setSkipHolidays(false);
  }

  const summary = buildAlertSummary({
    mode: 'bus', kind, name: t('alerts.busNo', { n: routeName }), once, onceUntil,
    days, skipHolidays, startTime, endTime, threshold: when.threshold, leadMin: when.leadMin,
  }, t);

  async function save() {
    if (!once && startTime >= endTime) return setError(t('alerts.form.timeOrder'));
    setBusy(true); setError(null);
    if (push.state === 'off') await push.enable();
    const r = await (edit
      ? fetch(`/api/alerts/${edit.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
      : once
        ? fetch('/api/alerts', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ once: true, region: station!.region, stationId: station!.id, stationName: station!.name,
            routeId: arrival!.routeId, routeName: arrival!.routeName, staOrder: arrival!.staOrder, ...when }),
        })
        : fetch('/api/alerts', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ region: station!.region, stationId: station!.id, stationName: station!.name, routeId: arrival!.routeId, routeName: arrival!.routeName,
            staOrder: arrival!.staOrder, ...settings, kind }),
        })).catch(() => null);
    setBusy(false);
    if (r?.ok && !edit) track('alert_create', { mode: 'bus', kind: once ? 'once' : kind });
    if (r?.ok) return onSaved();
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? t('alerts.err.saveRetry'));
    setUpgrade(d?.upgrade === true);
  }

  return (
    <PassGate onClose={onCancel} skip={!!edit}>
    <div>
      <h2>{t(last ? (edit ? 'alerts.form.titleLastEdit' : 'alerts.form.titleLast') : edit ? 'alerts.form.titleEdit' : 'alerts.form.title', { name: routeName })}</h2>
      <div className="muted">{edit ? stopLabel(edit.station_name) : `${stopLabel(station!.name)} · ${t('alerts.toward', { name: stopLabel(arrival!.routeDestName) })}`}</div>

      {!last && (
        <div className="field">
          <label>{t('alerts.preset.when')}</label>
          <div className="af-presets" role="group" aria-label={t('alerts.preset.when')}>
            {canOnce && <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'once'} onClick={() => pickTimePreset('once')}>{t('alerts.preset.once')}</button>}
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'commute'} onClick={() => pickTimePreset('commute')}>{t('alerts.preset.commute')}</button>
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'leave'} onClick={() => pickTimePreset('leave')}>{t('alerts.preset.leave')}</button>
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'custom'} onClick={() => pickTimePreset('custom')}>{t('alerts.preset.custom')}</button>
          </div>
        </div>
      )}

      {last
        ? <p className="muted">{t('alerts.form.lastNote', { n: LAST_MIN })}</p>
        : <WhenField value={when} onChange={setWhen} seats={edit ? edit.min_seats !== null : station!.region === 'gg' && arrival!.remainSeatCnt1 !== null && arrival!.remainSeatCnt1 >= 0 /* the Worker sees no seats at a Seoul stop */}
          pace={edit ? stopsPace(null, null) : stopsPace(arrival!.predictTimeSec1, arrival!.locationNo1)} walkMin={walkMin} />}

      {!once && (
        <>
          <div className="field">
            <label>{t('alerts.form.days')}</label>
            <div className="af-presets" role="group" aria-label={t('alerts.form.days')}>
              {(['weekdays', 'daily', 'weekends'] as const).map(p => (
                <button key={p} type="button" className="pill tap-pill" aria-pressed={activeDayPreset === p} onClick={() => pickDayPreset(p)}>
                  {t(`alerts.days.${p}`)}
                </button>
              ))}
            </div>
            <div className="seg" style={{ marginTop: 8 }}>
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
        </>
      )}

      <div className="af-summary" role="status"><Sparkles size={15} aria-hidden /><span>{summary}</span></div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onCancel} style={{ flex: 1 }}>{t('alerts.cancel')}</button>
        <button className="btn" onClick={save} disabled={busy || (!once && days === 0)} style={{ flex: 2 }}>
          <Bell size={16} aria-hidden /> {busy ? t('alerts.saving') : edit ? t('alerts.save') : once ? t('alerts.once.go') : t('alerts.form.create')}
        </button>
      </div>
    </div>
    </PassGate>
  );
}
