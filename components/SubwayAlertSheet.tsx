'use client';
// 지하철 알림 만들기: 도착 (kind 'arrival': 지금 한 번, or 매일 by "몇 시쯤 나가세요?"), 막차 ('last') or 첫차 ('first').
// Specs: docs/superpowers/specs/2026-11-15-subway-alerts-fast-exit-design.md §4-1, §5-1; the leaving time (2026-12-23): docs/PROJECT_SUMMARY.md §3-66.
import { useState, type ReactNode } from 'react';
import { kstNow, LAST_MIN, ONCE_MIN, onceWindow } from '@/lib/alert-logic.ts';
import { smartWindow } from '@/lib/alert-presets.ts';
import { canBoard, FIRST_MIN } from '@/lib/subway-alert-logic.ts';
import { ampm, DAY_KEYS, dayText, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { SUBWAY_MAX_STOPS, SUBWAY_MIN_STOPS } from '@/lib/subway-alert-input.ts';
import { guessLeave, isLeave, leaveExample, leaveWindow, stepTime } from '@/lib/leave-time.ts';
import { isHoliday } from '@/lib/holidays.ts';
import { bodyOf } from '@/lib/notifications.ts';
import { activeLeg, nextLeg, type SetLeg } from '@/lib/routine-set.ts';
import { LINES, type SubwayDirection, type SubwayLine } from '@/lib/subway.ts';
import { lineName as lineLabel, stationLabel, stationName } from '@/lib/station-names.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import type { LastTrain } from '@/lib/subway-last.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { isExpressKind, isExpressStop } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import { useNow } from '@/lib/use-now.ts';
import Sheet from './Sheet.tsx';
import PassGate from './PassGate.tsx';
import PushButton from './PushButton.tsx';
import RoutineBuilder from './RoutineBuilder.tsx';
import { usePush } from './usePush.ts';
import UpgradeLink from '@/components/UpgradeLink.tsx';
import { Bell, CalendarDays, Check, ChevronDown, Clock, Footprints, Repeat, TrainFront } from 'lucide-react';
import { track } from '@/lib/track.ts';

const WEEK = { 1: 'subway.week.weekday', 2: 'subway.week.sat', 3: 'subway.week.holiday' } as const;

// New: from the station screen (the line, direction and today's last/first train). Edit: one of my alerts (station, line and kind stay).
// arrival: once = open on 지금 한 번; leaveAt = the time to offer. onSaved's text is what the caller should say (none: already said here).
type Props = { onClose: () => void; onSaved: (say?: string) => void } & (({ name: string; line: Pick<SubwayLine, 'id' | 'name' | 'timetable'>; dir: Pick<SubwayDirection, 'updn' | 'heading'> & { trains?: SubwayDirection['trains'] } } & (
  { kind: 'last'; last: LastTrain; week: 1 | 2 | 3 }
  | { kind: 'first'; first: { time: string; dest: string }; week: 1 | 2 | 3; walkMin: number | null }
  | { kind: 'arrival'; walkMin: number | null; once?: boolean; leaveAt?: string })) | { edit: SubwayAlertItem });

/** One answer in a line, with 바꾸기 opening its control under it. */
function Row({ icon, text, children }: { icon: ReactNode; text: ReactNode; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="lv-row">
      <button type="button" className="lv-line" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {icon}<span className="grow">{text}</span><span className="lv-change">{t(open ? 'home.near.fold' : 'subway.lv.change')}<ChevronDown size={16} aria-hidden /></span>
      </button>
      {open && <div className="lv-open">{children}</div>}
    </div>
  );
}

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
  const clock = useNow(10_000), now = new Date(clock);
  const title = tr(({ arrival: 'subway.af.arrival', last: 'subway.af.last', first: 'subway.af.first' } as const)[kind]);
  const [once, setOnce] = useState(() => 'once' in p && !!p.once && !!onceWindow(kstNow(new Date())));
  const [days, setDays] = useState(() => e?.days ?? smartWindow(new Date(), kind).days);
  // no real-time feed: times from the timetable, arrival only by walk time (when editing the server says so if 정거장 전 is picked)
  const tt = 'line' in p && !!p.line.timetable;
  // 매일: one leaving time; manual = 정거장 전 or a window set by hand (every alert made before 12-23)
  const [manual, setManual] = useState(!!e && arrival && !isLeave(e));
  const [time, setTime] = useState(() => e?.start_time ?? ('leaveAt' in p ? p.leaveAt : undefined) ?? guessLeave(kstNow(new Date())));
  const [walkMode, setWalkMode] = useState(e ? e.lead_min !== null : arrival || !!walkMin);
  const [threshold, setThreshold] = useState(e?.threshold ?? 3);
  const [leadMin, setLeadMin] = useState(e?.lead_min ?? walkMin ?? (kind === 'first' ? 10 : 5));
  const [startTime, setStart] = useState(e?.start_time ?? '');
  const [endTime, setEnd] = useState(e?.end_time ?? '');
  const [skipHolidays, setSkipHolidays] = useState(e?.skip_holidays ?? true);
  const exHere = arrival && isExpressStop(expressJson, lineId, name) === true; // express trains stop here (listed lines only)
  const [expressOnly, setExpressOnly] = useState(e?.express_only ?? false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; offer: boolean } | null>(null); // saved: when it first rings, 되돌리기, the way back as a routine
  const [routine, setRoutine] = useState(false);
  const push = usePush();

  const byWalk = once || !manual || walkMode, ex = exHere && expressOnly;
  const window = manual ? { startTime, endTime } : leaveWindow(time);
  const heading = stationName(dir.heading, lang), line = lineLabel(lineName, lang);
  const trains = 'dir' in p ? (p.dir.trains ?? []).filter(x => (!ex || isExpressKind(x.kind)) && canBoard({ name, lineId, heading: dir.heading }, x.dest)) : [];
  const eg = arrival && byWalk ? leaveExample(trains, leadMin, clock) : null;
  const inMin = (n: number) => (n < 1 ? tr('subway.lv.soon') : tr('subway.lv.inMin', { n }));
  const example = eg && [eg.miss === null ? tr('subway.lv.eg', { b: eg.train }) : tr('subway.lv.egMiss', { a: inMin(eg.miss), b: eg.train }),
    eg.ring ? tr('subway.lv.egRing', { n: eg.ring }) : tr('subway.lv.egNow')].join(' ');
  const every = days ? (days === 127 ? dayText(days, tr) : tr('subway.lv.every', { day: dayText(days, tr) })) + (arrival && skipHolidays ? tr('subway.lv.noHol') : '') : tr('subway.lv.noDay');

  function toggleDay(bit: number) {
    setDays(days ^ bit);
    if (!((days ^ bit) & 31)) setSkipHolidays(false); // weekends only: a holiday makes no difference
  }
  function toManual() { const w = leaveWindow(time); setStart(w.startTime); setEnd(w.endTime); setManual(true); }

  const say = (r: Response | null, d: { error?: string; upgrade?: boolean } | null) => { setError(d?.error ?? tr('alerts.err.saveRetry')); setUpgrade(d?.upgrade === true); };
  async function save() {
    if (arrival && !once && window.startTime >= window.endTime) return setError(tr('alerts.form.timeOrder'));
    setBusy(true); setError(null);
    if (push.state === 'off') await push.enable();
    const when = arrival ? { threshold: byWalk ? null : threshold, leadMin: byWalk ? leadMin : null, expressOnly: ex, ...(once ? { once: true } : { ...window, skipHolidays }) }
      : kind === 'first' ? { leadMin: walkMode ? leadMin : null } : {};
    const r = await (e
      ? fetch(`/api/subway/alerts/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days, ...when }) })
      : fetch('/api/subway/alerts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, lineId, updn: dir.updn, heading: dir.heading, kind, days, ...when }),
      })).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) return say(r, d);
    if (e) return onSaved();
    track('alert_create', { mode: 'subway', kind: once ? 'once' : kind });
    if (once) return onSaved(tr('subway.lv.onceSaved', { time: ampm(d?.endTime ?? '', tr) }));
    if (kind !== 'arrival') return onSaved(tr(kind === 'last' ? 'subway.made.last' : 'subway.made.first'));
    setMade({ id: d.id, offer: false });
    if (byWalk && !ex && days & 31) fetch('/api/routines/sets').then(x => (x.ok ? x.json() : null)).then(s => { // room for a 출퇴근 set
      if (s && new Set(s.legs.map((l: SetLeg) => l.setNo)).size < s.max) setMade({ id: d.id, offer: true });
    }).catch(() => {});
  }
  async function drop() { return !!(await fetch(`/api/subway/alerts/${made!.id}`, { method: 'DELETE' }).catch(() => null))?.ok; }
  async function undo() {
    setBusy(true); setError(null);
    if (await drop()) return onClose();
    setBusy(false); setError(tr('alerts.err.delete'));
  }

  const stepper = (label: string, value: number, set: (n: number) => void, min: number, max: number, unit: 'subway.af.walkN' | 'alerts.when.stopsBold') => (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="tap" onClick={() => set(Math.max(min, value - 1))} disabled={value <= min} aria-label={tr('subway.af.less', { label })}>−</button>
      <output aria-live="polite">{rich(tr(unit, { n: value }))}</output>
      <button type="button" className="tap" onClick={() => set(Math.min(max, value + 1))} disabled={value >= max} aria-label={tr('subway.af.more', { label })}>+</button>
    </div>
  );
  const walkRow = (
    <Row icon={<Footprints size={19} aria-hidden />} text={rich(tr('subway.lv.walk', { n: leadMin }))}>{stepper(tr('subway.af.walk'), leadMin, setLeadMin, 1, 30, 'subway.af.walkN')}</Row>
  );
  const dayRow = (
    <Row icon={<CalendarDays size={19} aria-hidden />} text={every}>
      <div className="lv-days" role="group" aria-label={tr('alerts.form.days')}>
        {DAY_KEYS.map((d, i) => <button key={d} type="button" aria-pressed={(days & (1 << i)) !== 0} onClick={() => toggleDay(1 << i)}>{tr(d)}</button>)}
      </div>
      {arrival && <label className="check"><input type="checkbox" checked={skipHolidays} onChange={x => setSkipHolidays(x.target.checked)} /> {tr('alerts.skipHolidays')}</label>}
    </Row>
  );

  if (made && routine) {
    const leg: SetLeg = { id: 'prefill', setNo: 0, leg: window.startTime < '12:00' ? 'go' : 'back', label: '', days, ...window, skipHolidays, kind: 'subway', target: name,
      pausedOn: null, walkMin: leadMin, region: null, stationId: null, stationName: null, routeId: null, routeName: null, staOrder: null, lineId, updn: dir.updn, heading: dir.heading, transfer: null };
    return <RoutineBuilder prefill={leg} onClose={() => setRoutine(false)} onSaved={async () => onSaved(tr(await drop() ? 'subway.lv.moved' : 'subway.lv.movedKeep'))} />; // the set has this alert now
  }
  if (made) {
    const one = [{ days, ...window, skipHolidays, pausedOn: null }], k = kstNow(now), next = nextLeg(one, now, isHoliday), way = window.startTime < '12:00' ? 'back' : 'go';
    const day = next && (next.days === 0 ? tr('alerts.card.today') : next.days === 1 ? tr('alerts.card.tomorrow') : tr('subway.lv.weekday', { d: tr(DAY_KEYS[(new Date(`${next.date}T00:00:00Z`).getUTCDay() + 6) % 7]) }));
    return (
      <Sheet label={tr('subway.lv.done')} full onClose={() => onSaved()}>
        <div className="lv-done" role="status">
          <span className="lv-ok"><Check size={26} strokeWidth={3} aria-hidden /></span>
          <h2>{tr('subway.lv.done')}</h2>
          <p>{activeLeg(one, k, isHoliday(k.date)) ? tr('subway.lv.fromNow') : next && tr('subway.lv.first', { day: day!, time: ampm(window.startTime, tr) })}</p>
        </div>
        {made.offer && (
          <button type="button" className="lv-offer" onClick={() => setRoutine(true)}>
            <Repeat size={20} aria-hidden /><span className="grow"><b>{tr(way === 'go' ? 'subway.lv.offerGo' : 'subway.lv.offerBack')}</b><small>{tr('subway.lv.offerSub')}</small></span>
          </button>
        )}
        <div className="lv-push"><PushButton quiet /></div>
        {error && <p className="error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn ghost" onClick={undo} disabled={busy} style={{ flex: 1 }}>{tr('alerts.undo')}</button>
          <button type="button" className="btn" onClick={() => onSaved()} disabled={busy} style={{ flex: 2 }}>{tr('subway.lv.ok')}</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet label={e ? tr('subway.af.edit', { title }) : arrival ? tr('subway.af.new') : tr('subway.af.create', { title })} full onClose={onClose}>
      <PassGate onClose={onClose} skip={!!e}>
      <h2>{arrival ? tr('subway.lv.title', { dest: heading }) : `${line} ${e ? tr('subway.af.edit', { title }) : title}`}</h2>
      <div className="muted">{stationLabel(name, lang)} {arrival ? line : tr('subway.toward', { name: heading })}</div>
      {tt && <p className="muted">{rich(tr('subway.af.ttNote'))}</p>}

      {kind === 'last' ? (
        <>
          {'last' in p && <p>{rich(tr('subway.af.todayLast', { time: clockText(p.last.time), dest: stationName(p.last.dest, lang) }))} <span className="muted">{tr('subway.af.weekTt', { week: tr(WEEK[p.week]) })}</span></p>}
          <p className="muted">{tr('subway.af.lastNote', { n: LAST_MIN })}</p>
          {dayRow}
        </>
      ) : kind === 'first' ? (
        <>
          {'first' in p && <p>{rich(tr('subway.af.firstTrain', { time: clockText(p.first.time), dest: stationName(p.first.dest, lang) }))} <span className="muted">{tr('subway.af.weekTt', { week: tr(WEEK[p.week]) })}</span></p>}
          <div className="field">
            <label>{tr('alerts.when.title')}</label>
            <div className="seg pick">
              <button type="button" aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><Clock size={15} aria-hidden /> {tr('subway.af.minBefore', { n: FIRST_MIN })}</button>
              <button type="button" aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> {tr('alerts.when.byLeave')}</button>
            </div>
            {walkMode
              ? <>{stepper(tr('subway.af.walk'), leadMin, setLeadMin, 1, 30, 'subway.af.walkN')}<p className="when-hint">{tr('subway.af.firstWalkHint', { n: leadMin })}</p></>
              : <p className="when-hint">{tr('subway.af.firstHint', { n: FIRST_MIN })}</p>}
          </div>
          {dayRow}
          <p className="muted">{tr('subway.af.recalc')}</p>
        </>
      ) : (
        <>
          {!e && (
            <div className="seg pick lv-kind">
              <button type="button" aria-pressed={once} onClick={() => setOnce(true)}>{tr('subway.lv.once')}</button>
              <button type="button" aria-pressed={!once} onClick={() => setOnce(false)}>{tr('alerts.kind.daily')}</button>
            </div>
          )}
          {!once && (manual ? (
            <div className="field">
              {!tt && <div className="seg pick">
                <button type="button" aria-pressed={!walkMode} onClick={() => setWalkMode(false)}><TrainFront size={15} aria-hidden /> {tr('alerts.when.byStops')}</button>
                <button type="button" aria-pressed={walkMode} onClick={() => setWalkMode(true)}><Footprints size={15} aria-hidden /> {tr('alerts.when.byLeave')}</button>
              </div>}
              {!walkMode && <>{stepper(tr('alerts.when.stepper'), threshold, setThreshold, SUBWAY_MIN_STOPS, SUBWAY_MAX_STOPS, 'alerts.when.stopsBold')}<p className="when-hint">{tr('subway.af.stopHint')}</p></>}
              <div className="times lv-times">
                <input type="time" value={startTime} onChange={x => setStart(x.target.value)} aria-label={tr('alerts.startTime')} />
                <span>~</span>
                <input type="time" value={endTime} onChange={x => setEnd(x.target.value)} aria-label={tr('alerts.endTime')} />
              </div>
            </div>
          ) : (
            <div className="lv-when">
              <label htmlFor="lv-time">{tr('subway.lv.when')}</label>
              <div>
                <button type="button" className="tap" onClick={() => setTime(stepTime(time, -5))} aria-label={tr('subway.lv.earlier')}>−</button>
                <span className="lv-time"><b aria-hidden>{ampm(time, tr)}</b>
                  <input id="lv-time" type="time" value={time} onChange={x => x.target.value && setTime(x.target.value)} onClick={x => { try { x.currentTarget.showPicker(); } catch { /* opens by itself, or typed */ } }} /></span>
                <button type="button" className="tap" onClick={() => setTime(stepTime(time, 5))} aria-label={tr('subway.lv.later')}>+</button>
              </div>
            </div>
          ))}
          {byWalk && walkRow}
          {!once && dayRow}
          {exHere && <label className="check"><input type="checkbox" checked={expressOnly} onChange={x => setExpressOnly(x.target.checked)} /> {tr('subway.af.exOnly')}</label>}
          <div className="lv-push-eg" role="status">
            <small>{once ? tr('subway.lv.within', { n: ONCE_MIN }) : manual ? tr('subway.lv.between', { a: startTime, b: endTime }) : tr('subway.lv.about', { time: ampm(time, tr) })}</small>
            <b>{bodyOf(byWalk ? tr('push.sub.leave', { line, ex: ex ? tr('push.sub.exAfter') : '', n: leadMin + 1, tt: tt ? tr('push.sub.tt') : '' })
              : tr('push.sub.away', { line, heading, ex: ex ? tr('push.sub.exBefore') : '', n: threshold, m: threshold * 2 }))}</b>
            <span>{stationLabel(name, lang)}, {tr('subway.toward', { name: heading })}</span>
          </div>
          {example && <p className="when-hint">{example}</p>}
          {!once && <button type="button" className="link-btn lv-manual" onClick={() => (manual ? (setTime(startTime || time), setManual(false)) : toManual())}>{tr(manual ? 'subway.lv.simple' : tt ? 'subway.lv.manualTt' : 'subway.lv.manual')}</button>}
        </>
      )}

      <div className="lv-push"><PushButton quiet /></div>
      {error && <p className="error">{error}</p>}
      {upgrade && <UpgradeLink />}
      <div className="sheet-actions">
        <button type="button" className="btn" onClick={save} disabled={busy || (!once && days === 0)} style={{ flex: 1 }}>
          <Bell size={18} aria-hidden /> {busy ? tr('alerts.saving') : e ? tr('alerts.save') : arrival ? tr(once ? 'subway.lv.goOnce' : 'subway.lv.go') : tr('alerts.form.create')}
        </button>
      </div>
      </PassGate>
    </Sheet>
  );
}
