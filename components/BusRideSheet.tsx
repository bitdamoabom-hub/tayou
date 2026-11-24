'use client';
// 버스 하차 알림: "탔어요" on a bus → pick the stop to get off at and when to be told. The subway's RideSheet for buses.
// Plan: docs/superpowers/plans/2026-11-19-alerts-hub-and-bus-ride.md §3
import { useEffect, useState } from 'react';
import { findMySeq, type RouteStop } from '@/lib/bus-position.ts';
import { alertStopName, stopMatches } from '@/lib/bus-ride.ts';
import { useFavorites } from '@/lib/favorites.ts';
import { Bell, History, Route, Star } from 'lucide-react';
import { once } from './BusView.tsx';
import Sheet from './Sheet.tsx';
import PushButton from './PushButton.tsx';
import { BEFORE_TEXT } from './RideSheet.tsx';
import { markTransfer, myRoutines } from '@/lib/routine.ts';
import { track } from '@/lib/track.ts';
import { nearestAhead, rideDests } from '@/lib/routine-transfer.ts';
import { firstNear } from '@/lib/routine-reverse.ts';

export type BusRide = { routeId: string; routeName: string; plate: string; destName: string; before: 0 | 1 | 2 };
export type BusRideFor = { routeId: string; routeName: string; stationId: string; staOrder: number | null; plate?: string | null };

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
  const [stops, setStops] = useState<RouteStop[] | null | undefined>(undefined);
  const [dest, setDest] = useState<number | null>(null); // seq
  const [before, setBefore] = useState<0 | 1 | 2>(1);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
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
  const routine = [...mine, ...(boardSeq === null ? [] : mineAt.flatMap(p => firstNear(ahead, boardSeq, p)?.seq ?? []))];
  const destIdx = ahead.findIndex(s => s.seq === dest);
  const favIds = new Set((favs ?? []).map(f => f.id));
  const mark = (s: RouteStop) => (favIds.has(s.id) ? '★' : routine.includes(s.seq) ? '루틴' : s.id === lastId ? '최근' : null);
  const quick = ahead.filter((s, i) => mark(s) && ahead.findIndex(x => x.id === s.id) === i).slice(0, 3);
  const searching = !!q.trim();
  const shown = searching ? ahead.filter(s => stopMatches(s.name, q)) : all ? ahead : ahead.slice(0, SHOW);
  const at = alertStopName(ahead, destIdx, before);

  useEffect(() => { // nothing picked yet: my routine's stop, the first one still ahead (nearest first: round routes count past the turnaround)
    const seq = nearestAhead(ahead.map(s => s.seq), routine);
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
    if (dest === null || boardSeq === null) return setError('내릴 정류장을 골라 주세요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/bus/rides', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routeId: bus.routeId, routeName: bus.routeName, boardSeq, destSeq: dest, before, plate: bus.plate ?? undefined }),
    }).catch(() => null);
    setBusy(false);
    const d = await r?.json().catch(() => null);
    if (r?.ok) {
      saveLast(bus.routeId, ahead[destIdx].id);
      track('ride_start', { mode: 'bus', transfer: !!d.transferOff });
      if (d.transferOff) markTransfer(d.transferOff); // home shows the next ride (lib/routine.ts)
      return onSaved({ routeId: bus.routeId, routeName: bus.routeName, plate: d.plate, destName: d.destName, before });
    }
    setError(d?.error ?? '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="버스 하차 알림 만들기" full onClose={onClose}>
      <h2>어디서 내리세요?</h2>
      <div className="muted">{bus.routeName}번{bus.plate ? ` · ${bus.plate.slice(-4)}` : ''} · {stops?.find(s => s.seq === boardSeq)?.name ?? ''}에서 탐</div>
      {stops === undefined ? <div className="skeleton card-skel" style={{ marginTop: 14 }} />
        : !ahead.length ? <p className="muted">이 버스가 가는 정류장을 찾지 못했어요.</p>
        : (<>
          <input className="br-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`정류장 이름으로 찾기 · 앞으로 ${ahead.length}곳`}
            aria-label="내릴 정류장 찾기" enterKeyHint="search" />
          {!searching && quick.length > 0 && (
            <div className="br-quick">
              {quick.map(s => (
                <button key={s.seq} className="br-chip" aria-pressed={dest === s.seq} onClick={() => pick(s.seq, true)}>{mark(s) === '★' ? <Star size={14} aria-hidden /> : mark(s) === '루틴' ? <Route size={14} aria-hidden /> : <History size={14} aria-hidden />} {s.name} <span className="br-n">{ahead.indexOf(s) + 1}정거장</span></button>
              ))}
            </div>
          )}
          <ol className={`br-line${searching ? ' found' : ''}`}>
            {!searching && <li className="br-row board"><span className="br-dot" /><span className="br-name">{stops?.find(s => s.seq === boardSeq)?.name} · 탄 곳</span></li>}
            {shown.map(s => {
              const i = ahead.indexOf(s), m = mark(s);
              const cls = i === destIdx ? ' on' : destIdx > i ? ' past' : '';
              return (
                <li key={s.seq} id={`br-${s.seq}`} className={`br-row${cls}`}>
                  <button aria-pressed={i === destIdx} onClick={() => pick(s.seq, searching)}>
                    <span className="br-dot" />
                    <span className="br-name">{s.name}{m && <span className="br-mark">{m === '★' ? <Star size={13} aria-label="즐겨찾기" /> : m}</span>}
                      {destIdx >= 0 && before > 0 && i === destIdx - before && <span className="br-mark bell"><Bell size={13} aria-label="여기서 알림" /></span>}</span>
                    <span className="br-n">{i + 1}정거장</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {searching && !shown.length && <p className="muted">이 버스는 &lsquo;{q.trim()}&rsquo;에 가지 않아요.</p>}
          {!searching && !all && ahead.length > SHOW && <button className="link-btn br-more" onClick={() => setAll(true)}>남은 {ahead.length - SHOW}곳 더 보기</button>}
        </>)}
      <p className="muted" style={{ fontSize: 13 }}>버스 위치는 1분마다 확인해요. 알림을 보내면 끝나고, 3시간이 지나거나 버스 위치를 10분 넘게 놓치면 저절로 꺼져요. 지하철 하차 알림은 꺼져요.</p>
      <div style={{ display: 'grid', gap: 8 }}><PushButton quiet /></div>
      <div className="sheet-actions br-foot">
        <div className="seg" role="group" aria-label="언제 알려드릴까요?">
          {([2, 1, 0] as const).map(b => <button key={b} aria-pressed={before === b} onClick={() => setBefore(b)}>{BEFORE_TEXT[b]}</button>)}
        </div>
        <p className="br-recap" role="status">
          {destIdx < 0 ? '내릴 정류장을 골라 주세요.'
            : before === 0 ? <><b>{ahead[destIdx].name}</b>에 닿을 때 알려요. 1분쯤 늦을 수 있어요.</>
            : at ? <><Bell size={14} aria-hidden /> <b>{at}</b>에 오면 알려요 · {ahead[destIdx].name}까지 {before}정거장</>
            : <>바로 다음 정류장이라 타자마자 알려요. &lsquo;도착할 때&rsquo;를 고르면 그 정류장에서 알려요.</>}
        </p>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
        <div className="br-btns">
          <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
          <button className="btn" onClick={save} disabled={busy || !ahead.length} style={{ flex: 2 }}>{busy ? '저장 중…' : '하차 알림 켜기'}</button>
        </div>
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
