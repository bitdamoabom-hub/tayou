'use client';
// 지하철 알림 만들기: 막차 (kind 'last'), 첫차 (kind 'first') or 도착 (kind 'arrival'). Spec: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-1, §5-1.
import { useMemo, useState } from 'react';
import { LAST_MIN } from '@/lib/alert-logic.ts';
import { buildAlertSummary, DAY_PRESETS, dayPresetOf, smartWindow, TIME_PRESET_RANGE, timePresetOf, type DayPreset } from '@/lib/alert-presets.ts';
import { FIRST_MIN } from '@/lib/subway-alert-logic.ts';
import { DAY_KEYS, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { SUBWAY_MAX_STOPS, SUBWAY_MIN_STOPS } from '@/lib/subway-alert-input.ts';
import { LINES, type SubwayDirection, type SubwayLine } from '@/lib/subway.ts';
import { lineName as lineLabel, stationLabel, stationName } from '@/lib/station-names.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import type { LastTrain } from '@/lib/subway-last.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { isExpressStop } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import Sheet from './Sheet.tsx';
import PassGate from './PassGate.tsx';
import PushButton from './PushButton.tsx';
import { usePush } from './usePush.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { Bell, Clock, Footprints, Sparkles, TrainFront } from 'lucide-react';
import { track } from '@/lib/track.ts';

const WEEK = { 1: 'subway.week.weekday', 2: 'subway.week.sat', 3: 'subway.week.holiday' } as const;

// New: from the station screen (the line, direction and today's last/first train). Edit: one of my alerts (station, line and kind stay).
type Props = { onClose: () => void; onSaved: () => void } & (({ name: string; line: SubwayLine; dir: SubwayDirection } & ({ kind: 'last'; last: LastTrain; week: 1 | 2 | 3 }
  | { kind: 'first'; first: { time: string; dest: string }; week: 1 | 2 | 3; walkMin: number | null }
  | { kind: 'arrival'; walkMin: number | null })) | { edit: SubwayAlertItem });

export default function SubwayAlertSheet(p: Props) {
  const lang = useLang();
  const tr = useT();
  const { onClose, onSaved } = p;
  const e = 'edit' in p ? p.edit : null;
  const kind = e ? e.kind : 'kind' in p ? p.kind : 'arrival';
  const name = e ? e.name : 'name' in p ? p.name : '';
  const lineName = e ? LINES[e.line_id]?.name ?? '' : 'line' in p ? p.line.name : '';
  const lineId = e ? e.line_id : 'line' in p ? p.line.id : '';
  const dir = e ? { updn: e.updn, heading: e.heading } : 'dir' in p ? p.dir : { updn: '', heading: '' };
  const walkMin = 'walkMin' in p ? p.walkMin : null;
  const arrival = kind === 'arrival';
  const def = useMemo(() => smartWindow(new Date(), kind), [kind]);
  const title = tr(({ arrival: 'subway.af.arrival', last: 'subway.af.last', first: 'subway.af.first' } as const)[kind]);
  const [days, setDays] = useState(e?.days ?? def.days);
  // no real-time feed: times from the timetable, arrival only by walk time (when editing the server says so if 정거장 전 is picked)
  const tt = 'line' in p && !!p.line.timetable;
  const [walkMode, setWalkMode] = useState(e ? e.lead_min !== null : kind !== 'last' && (!!walkMin || (arrival && tt)));
  const [threshold, setThreshold] = useState(e?.threshold ?? 3);
  const [leadMin, setLeadMin] = useState(e?.lead_min ?? walkMin ?? (kind === 'first' ? 10 : 5));
  const [startTime, setStart] = useState(e?.start_time ?? def.startTime);
  const [endTime, setEnd] = useState(e?.end_time ?? def.endTime);
  const [skipHolidays, setSkipHolidays] = useState(e?.skip_holidays ?? true);
  const exHere = arrival && isExpressStop(expressJson, lineId, name) === true; // express trains stop here (listed lines only)
  const [expressOnly, setExpressOnly] = useState(e?.express_only ?? false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const push = usePush();

  const activeTimePreset = timePresetOf(startTime, endTime, false);
  const activeDayPreset = dayPresetOf(days);

  function pickDayPreset(pr: DayPreset) {
    setDays(DAY_PRESETS[pr]);
    if (pr === 'weekends') setSkipHolidays(false);
  }

  function pickTimePreset(pr: 'commute' | 'leave' | 'custom') {
    if (pr === 'commute' || pr === 'leave') {
      setStart(TIME_PRESET_RANGE[pr].startTime);
      setEnd(TIME_PRESET_RANGE[pr].endTime);
      if (days === 96) setDays(31);
    }
  }

  const summary = buildAlertSummary({
    mode: 'subway', kind, name: `${stationLabel(name, lang)} ${lineLabel(lineName, lang)}`,
    days, skipHolidays, startTime, endTime,
    threshold: walkMode ? null : threshold, leadMin: walkMode ? leadMin : null,
  }, tr);

  async function save() {
    if (arrival && startTime >= endTime) return setError(tr('alerts.form.timeOrder'));
    setBusy(true); setError(null);
    if (push.state === 'off') await push.enable();
    const when = arrival ? { threshold: walkMode ? null : threshold, leadMin: walkMode ? leadMin : null, startTime, endTime, skipHolidays, expressOnly: exHere && expressOnly }
      : kind === 'first' ? { leadMin: walkMode ? leadMin : null } : {};
    const r = await (e
      ? fetch(`/api/subway/alerts/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days, ...when }) })
      : fetch('/api/subway/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, lineId, updn: dir.updn, heading: dir.heading, kind, days, ...when }),
      })).catch(() => null);
    setBusy(false);
    if (r?.ok && !e) track('alert_create', { mode: 'subway', kind });
    if (r?.ok) return onSaved();
    const d = await r?.json().catch(() => null);
    setError(d?.error ?? tr('alerts.err.saveRetry'));
    setUpgrade(d?.upgrade === true);
  }

  const stepper = (label: string, value: number, set: (n: number) => void, min: number, max: number, unit: 'subway.af.walkN' | 'alerts.when.stopsBold') => (
    <div className="stepper" role="group" aria-label={label}>
      <button className="tap" onClick={() => set(Math.max(min, value - 1))} disabled={value <= min} aria-label={tr('subway.af.less', { label })}>−</button>
      <output aria-live="polite">{rich(tr(unit, { n: value }))}</output>
      <button className="tap" onClick={() => set(Math.min(max, value + 1))} disabled={value >= max} aria-label={tr('subway.af.more', { label })}>+</button>
    </div>
  );

  return (
    <Sheet label={e ? tr('subway.af.edit', { title }) : arrival ? tr('subway.af.new') : tr('subway.af.create', { title })} full onClose={onClose}>
      <PassGate onClose={onClose} skip={!!e}>
      <h2>{lineLabel(lineName, lang)} {e ? tr('subway.af.edit', { title }) : title}</h2>
      <div className="muted">{stationLabel(name, lang)} · {tr('subway.toward', { name: stationName(dir.heading, lang) })}</div>
      {tt && <p className="muted">{rich(tr('subway.af.ttNote'))}</p>}

      {kind === 'last' ? (
        <>
          {'last' in p && <p>{rich(tr('subway.af.todayLast', { time: clockText(p.last.time), dest: stationName(p.last.dest, lang) }))} <span className="muted">{tr('subway.af.weekTt', { week: tr(WEEK[p.week]) })}</span></p>}
          <p className="muted">{tr('subway.af.lastNote', { n: LAST_MIN })}</p>
        </>
      ) : kind === 'first' ? (
        <>
          {'first' in p && <p>{rich(tr('subway.af.firstTrain', { time: clockText(p.first.time), dest: stationName(p.first.dest, lang) }))} <span className="muted">{tr('subway.af.weekTt', { week: tr(WEEK[p.week]) })}</span></p>}
          <div className="field">
            <label>{tr('alerts.when.title')}</label>
            <div className="seg">
              <button aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><Clock size={15} aria-hidden /> {tr('subway.af.minBefore', { n: FIRST_MIN })}</button>
              <button aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> {tr('alerts.when.byLeave')}</button>
            </div>
            {walkMode
              ? <>{stepper(tr('subway.af.walk'), leadMin, setLeadMin, 1, 30, 'subway.af.walkN')}<p className="when-hint">{tr('subway.af.firstWalkHint', { n: leadMin })}</p></>
              : <p className="when-hint">{tr('subway.af.firstHint', { n: FIRST_MIN })}</p>}
          </div>
          <p className="muted">{tr('subway.af.recalc')}</p>
        </>
      ) : (
        <div className="field">
          <label>{tr('alerts.when.title')}</label>
          {!tt && <div className="seg">
            <button aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><TrainFront size={15} aria-hidden /> {tr('alerts.when.byStops')}</button>
            <button aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> {tr('alerts.when.byLeave')}</button>
          </div>}
          {walkMode
            ? <>{stepper(tr('subway.af.walk'), leadMin, setLeadMin, 1, 30, 'subway.af.walkN')}<p className="when-hint">{tr('subway.af.arrWalkHint', { n: leadMin })}</p></>
            : <>{stepper(tr('alerts.when.stepper'), threshold, setThreshold, SUBWAY_MIN_STOPS, SUBWAY_MAX_STOPS, 'alerts.when.stopsBold')}<p className="when-hint">{tr('subway.af.stopHint')}</p></>}
          {exHere && <label className="check"><input type="checkbox" checked={expressOnly} onChange={e => setExpressOnly(e.target.checked)} /> {tr('subway.af.exOnly')}</label>}
        </div>
      )}

      <div className="field">
        <label>{tr('alerts.form.days')}</label>
        <div className="af-presets" role="group" aria-label={tr('alerts.form.days')}>
          {(['weekdays', 'daily', 'weekends'] as const).map(pr => (
            <button key={pr} type="button" className="pill tap-pill" aria-pressed={activeDayPreset === pr} onClick={() => pickDayPreset(pr)}>
              {tr(`alerts.days.${pr}`)}
            </button>
          ))}
        </div>
        <div className="seg" style={{ marginTop: 8 }}>
          {DAY_KEYS.map((d, i) => (
            <button key={d} aria-pressed={(days & (1 << i)) !== 0} onClick={() => setDays(days ^ (1 << i))}>{tr(d)}</button>
          ))}
        </div>
        {arrival && <label className="check"><input type="checkbox" checked={skipHolidays} onChange={e => setSkipHolidays(e.target.checked)} /> {tr('alerts.skipHolidays')}</label>}
      </div>

      {arrival && (
        <div className="field">
          <label>{tr('alerts.form.window')}</label>
          <div className="af-presets" role="group" aria-label={tr('alerts.preset.when')} style={{ marginBottom: 8 }}>
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'commute'} onClick={() => pickTimePreset('commute')}>{tr('alerts.preset.commute')}</button>
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'leave'} onClick={() => pickTimePreset('leave')}>{tr('alerts.preset.leave')}</button>
            <button type="button" className="pill tap-pill" aria-pressed={activeTimePreset === 'custom'} onClick={() => pickTimePreset('custom')}>{tr('alerts.preset.custom')}</button>
          </div>
          <div className="times">
            <input type="time" value={startTime} onChange={e => setStart(e.target.value)} aria-label={tr('alerts.startTime')} />
            <span>~</span>
            <input type="time" value={endTime} onChange={e => setEnd(e.target.value)} aria-label={tr('alerts.endTime')} />
          </div>
        </div>
      )}

      <div className="af-summary" role="status"><Sparkles size={15} aria-hidden /><span>{summary}</span></div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{tr('alerts.cancel')}</button>
        <button className="btn" onClick={save} disabled={busy || days === 0} style={{ flex: 2 }}>
          <Bell size={16} aria-hidden /> {busy ? tr('alerts.saving') : e ? tr('alerts.save') : tr('alerts.form.create')}
        </button>
      </div>
      </PassGate>
    </Sheet>
  );
}
