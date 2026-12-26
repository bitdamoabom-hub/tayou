'use client';
// 버스 하차 알림: "탔어요" on a bus → pick the stop to get off at and when to be told. The subway's RideSheet for buses.
// Plan: docs/superpowers/plans/2026-11-19-alerts-hub-and-bus-ride.md §3
import { useEffect, useState } from 'react';
import { findMySeq, type RouteStop } from '@/lib/bus-position.ts';
import { alertStopName, stopMatches, wayStopSeq } from '@/lib/bus-ride.ts';
import { useFavorites } from '@/lib/favorites.ts';
import { Bell, History, Route, Star } from 'lucide-react';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { signKo } from '@/lib/sign-name.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { once } from './BusView.tsx';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { BEFORE_KEY } from './RideSheet.tsx';
import { rich, useT } from '@/lib/i18n/client.tsx';
import { markTransfer, myRoutines } from '@/lib/routine.ts';
import { track } from '@/lib/track.ts';
import { keepRide } from '@/lib/subway-ride-page.ts';
import { needPass } from '@/lib/pass.ts';
import { PassCard } from './PassGate.tsx';
import { rideDests } from '@/lib/routine-transfer.ts';
import { ridePick, routineStops } from '@/lib/routine-reverse.ts';
import type { tripTransfer } from '@/lib/trip-guide.ts';

export type BusRide = { routeId: string; routeName: string; plate: string; destName: string; before: 0 | 1 | 2 };
/** destName: the stop to get off at, picked for me when it is ahead (길찾기 knows it). */
/** transfer: the 길찾기 way's next ride (lib/trip-guide.ts tripTransfer), sent only when I get off where the way changes; the server keeps it for subscribers. */
export type BusRideFor = { routeId: string; routeName: string; stationId: string; staOrder: number | null; plate?: string | null; destName?: string;
  destAt?: { lng: number; lat: number }; transfer?: ReturnType<typeof tripTransfer> };

/** The bus I'm on now: null = none, undefined = logged out (or failed: no 탔어요 then). */
export const loadBusRide = (): Promise<BusRide | null | undefined> =>
  fetch('/api/bus/rides').then(r => (r.ok ? r.json() : null)).then(d => (d ? d.ride ?? null : undefined), () => undefined);
export const cancelBusRide = () => fetch('/api/bus/rides', { method: 'DELETE' }).catch(() => null);

type Props = { bus: BusRideFor; onClose: () => void; onSaved: (r: BusRide) => void };

const SHOW = 10; // stops listed before "남은 N곳 더 보기"
const LAST_KEY = 'tayou.busRideLast'; // routeId → stop id I last got off at, on this device
const readLast = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') ?? {}; } catch { return {}; } };
function saveLast(routeId: string, stopId: string) {
  try { localStorage.setItem(LAST_KEY, JSON.stringify({ ...readLast(), [routeId]: stopId })); } catch { /* private mode */ }
}

export default function BusRideSheet({ bus, onClose, onSaved }: Props) {
  const t = useT();
  useStopNames(); // redraw when the stop names file comes in
  const [stops, setStops] = useState<RouteStop[] | null | undefined>(undefined);
  const [dest, setDest] = useState<number | null>(null); // seq
  const [before, setBefore] = useState<0 | 1 | 2>(1);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [passFor, setPassFor] = useState<BusRide | null>(null); // saved; today's pass card shows before closing
  const [jump, setJump] = useState<number | null>(null); // seq to scroll to after a search or shortcut pick
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const favs = useFavorites();
  const [lastId] = useState(() => readLast()[bus.routeId]);
  const [mine, setMine] = useState<number[]>([]); // where my routines get off this route (seqs), picked for me
  const [mineAt, setMineAt] = useState<RouteStop[]>([]); // the same from a routine's extra bus: the own route's stop, to get off near
  useEffect(() => {
    myRoutines().then(rs => {
      const ds = rideDests(rs, { kind: 'bus', routeId: bus.routeId });
      setMine(ds.flatMap(d => (d.seq === null ? [] : [d.seq])));
      Promise.all(ds.flatMap(d => (d.near ? [d.near] : [])).map(n => once<RouteStop[]>(`/api/routes/${n.routeId}/stops`)
        .then(st => st.find(s => s.seq === n.seq), () => undefined)))
        .then(ps => setMineAt(ps.filter((p): p is RouteStop => !!p)));
    });
  }, [bus.routeId]);

  useEffect(() => { once<RouteStop[]>(`/api/routes/${bus.routeId}/stops`).then(setStops, () => setStops(null)); }, [bus.routeId]);
  useEffect(() => { if (jump !== null) document.getElementById(`br-${jump}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [jump]);
  const boardSeq = stops ? findMySeq(stops, bus.stationId, bus.staOrder) : null;
  const ahead = stops && boardSeq !== null ? stops.filter(s => s.seq > boardSeq) : [];
  const routine = routineStops(ahead, mine, mineAt);
  const destIdx = ahead.findIndex(s => s.seq === dest);
  const favIds = new Set((favs ?? []).map(f => f.id));
  const mark = (s: RouteStop) => (favIds.has(s.id) ? 'fav' : routine.includes(s.seq) ? 'routine' : s.id === lastId ? 'recent' : null);
  const quick = ahead.filter((s, i) => mark(s) && ahead.findIndex(x => x.id === s.id) === i).slice(0, 3);
  const searching = !!q.trim();
  const shown = searching ? ahead.filter(s => stopMatches(s.name, q) || stopMatches(stopLabel(s.name), q)) : all ? ahead : ahead.slice(0, SHOW);
  const at = alertStopName(ahead, destIdx, before);

  useEffect(() => { // nothing picked yet: my routine's stop, the first one still ahead (nearest first: round routes count past the turnaround)
    const seq = wayStopSeq(ahead, bus.destName, bus.destAt) ?? ridePick(ahead, mine, mineAt);
    if (dest === null && seq !== undefined) pick(seq, !q.trim()); // a search I already typed stays
  }, [ahead.length, routine.join()]); // eslint-disable-line react-hooks/exhaustive-deps -- once the stops and my routines are in

  function pick(seq: number, scroll: boolean) {
    setDest(seq); setError(null);
    if (!scroll) return;
    setQ('');
    if (ahead.findIndex(s => s.seq === seq) >= SHOW) setAll(true);
    setJump(null); setTimeout(() => setJump(seq), 0);
  }

  async function save() {
    if (dest === null || boardSeq === null) return setError(t('bus.ride.pickDest'));
    const tr = bus.transfer && dest === wayStopSeq(ahead, bus.destName, bus.destAt) ? { ...bus.transfer, off: { ...bus.transfer.off, seq: dest } } : undefined;
    setBusy(true); setError(null);
    const r = await fetch('/api/bus/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routeId: bus.routeId, routeName: bus.routeName, boardSeq, destSeq: dest, before, plate: bus.plate ?? undefined, transfer: tr }),
    }).catch(() => null);
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok) {
      saveLast(bus.routeId, ahead[destIdx].id);
      keepRide(null); // one vehicle at a time: the server dropped my train too
      track('ride_start', { mode: 'bus', transfer: !!d.transferOff });
      if (d.transferOff) markTransfer(d.transferOff); // home shows the next ride (lib/routine.ts)
      const ride = { routeId: bus.routeId, routeName: bus.routeName, plate: d.plate, destName: d.destName, before };
      return (await needPass()) ? setPassFor(ride) : onSaved(ride); // the 하차 알림 is on either way
    }
    setError(d?.error ?? t('bus.ride.saveFail'));
  }

  if (passFor) return (
    <Sheet label={t('alerts.pass.label')} fit onClose={() => onSaved(passFor)}>
      <PassCard after onPassed={() => onSaved(passFor)} onClose={() => onSaved(passFor)} />
    </Sheet>
  );
  return (
    <Sheet label={t('bus.ride.label')} full onClose={onClose}>
      <h2>{t('bus.ride.where')}</h2>
      <div className="muted">{t('bus.route', { route: bus.routeName })}{bus.plate ? ` · ${bus.plate.slice(-4)}` : ''} · {t('bus.ride.boardedAt', { name: stopLabel(stops?.find(s => s.seq === boardSeq)?.name ?? '') })}</div>
      {stops === undefined ? <div className="skeleton card-skel" style={{ marginTop: 14 }} />
        : !ahead.length ? <p className="muted">{t('bus.ride.noStops')}</p>
        : (<>
          <input className="br-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('bus.ride.searchPh', { n: ahead.length })}
            aria-label={t('bus.ride.searchLabel')} enterKeyHint="search" />
          {!searching && quick.length > 0 && (
            <div className="br-quick">
              {quick.map(s => (
                <button key={s.seq} className="br-chip" aria-pressed={dest === s.seq} onClick={() => pick(s.seq, true)}>{mark(s) === 'fav' ? <Star size={14} aria-hidden /> : mark(s) === 'routine' ? <Route size={14} aria-hidden /> : <History size={14} aria-hidden />} {stopLabel(s.name)} <span className="br-n">{t('bus.ride.nStops', { n: ahead.indexOf(s) + 1 })}</span></button>
              ))}
            </div>
          )}
          <ol className={`br-line${searching ? ' found' : ''}`}>
            {!searching && <li className="br-row board"><span className="br-dot" /><span className="br-name">{t('bus.ride.board', { name: stopLabel(stops?.find(s => s.seq === boardSeq)?.name ?? '') })}</span></li>}
            {shown.map(s => {
              const i = ahead.indexOf(s), m = mark(s), ko = signKo('bus', s.name, stopLabel(s.name)); // the sign's Hangul under a translation
              const cls = i === destIdx ? ' on' : destIdx > i ? ' past' : '';
              return (
                <li key={s.seq} id={`br-${s.seq}`} className={`br-row${cls}`}>
                  <button aria-pressed={i === destIdx} onClick={() => pick(s.seq, searching)}>
                    <span className="br-dot" />
                    <span className="br-name">{stopLabel(s.name)}{m && <span className="br-mark">{m === 'fav' ? <Star size={13} aria-label={t('bus.my.fav')} /> : t(m === 'routine' ? 'bus.ride.routine' : 'bus.ride.recent')}</span>}
                      {destIdx >= 0 && before > 0 && i === destIdx - before && <span className="br-mark bell"><Bell size={13} aria-label={t('bus.ride.alertHere')} /></span>}
                      {ko && <span className="br-ko" lang="ko">{ko}</span>}</span>
                    <span className="br-n">{t('bus.ride.nStops', { n: i + 1 })}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {searching && !shown.length && <p className="muted">{t('bus.ride.notGoing', { q: q.trim() })}</p>}
          {!searching && !all && ahead.length > SHOW && <button className="link-btn br-more" onClick={() => setAll(true)}>{t('bus.ride.more', { n: ahead.length - SHOW })}</button>}
        </>)}
      <p className="muted" style={{ fontSize: 13 }}>{t('bus.ride.note')}</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      <div className="sheet-actions br-foot">
        <div className="seg pick" role="group" aria-label={t('bus.ride.when')}>
          {([2, 1, 0] as const).map(b => <button key={b} aria-pressed={before === b} onClick={() => setBefore(b)}>{t(BEFORE_KEY[b])}</button>)}
        </div>
        <p className="br-recap" role="status">
          {destIdx < 0 ? t('bus.ride.pickDest')
            : before === 0 ? rich(t('bus.ride.recapAt', { name: stopLabel(ahead[destIdx].name) }))
            : at ? <><Bell size={14} aria-hidden /> {rich(t('bus.ride.recapBefore', { at: stopLabel(at), dest: stopLabel(ahead[destIdx].name), n: before }))}</>
            : t('bus.ride.recapNext')}
        </p>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
        <div className="br-btns">
          <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>{t('bus.cancel')}</button>
          <button className="btn" onClick={save} disabled={busy || !ahead.length} style={{ flex: 2 }}>{t(busy ? 'bus.ride.saving' : 'bus.ride.turnOn')}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** "🚌 광화문에서 내리기 · 721번 · 1정거장 전 알림 [그만]" while a bus ride is on. */
export function BusRideBanner({ ride, onCancel }: { ride: BusRide; onCancel: () => void }) {
  const t = useT();
  return (
    <div className="card ride-banner" role="status">
      <span className="grow">🚌 {rich(t('bus.ride.bannerDest', { dest: stopLabel(ride.destName) }))} <span className="muted">· {t('bus.ride.bannerMeta', { route: ride.routeName, plate: ride.plate.slice(-4), before: t(BEFORE_KEY[ride.before]) })}</span></span>
      <button className="pill tap-pill" onClick={onCancel}>{t('bus.ride.stop')}</button>
    </div>
  );
}
