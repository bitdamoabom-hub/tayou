'use client';
// Making a commute set (launch switch on): ① 언제 + 무엇을 타는지 → ② 어디서 (a favorite stop or station) → ③ 노선·방면, 걸어서,
// ④ 갈아타요 (optional, one page per question: where I get off, where and what I take next, how far it goes, the walk), first 출근, then 퇴근 (or 출근만 저장). Saved with one POST /api/routines/sets. Design: docs/design/routine-builder.html (user's design, 11-20)
import { useEffect, useRef, useState } from 'react';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { DAY_KEYS, dayText } from '@/lib/alerts-client.ts';
import { DAY_PRESETS, dayPresetOf, ROUTINE_TIME_PRESETS, type DayPreset } from '@/lib/alert-presets.ts';
import { searchCity } from '@/lib/region.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { usePush } from './usePush.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { lineMark, lineName, stationLabel } from '@/lib/station-names.ts';
import type { Tr } from '@/lib/i18n/index.ts';
import type { Arrival } from '@/lib/alert-logic.ts';
import { DEFAULT_STOPS, MAX_ALSO, sameBus } from '@/lib/alert-logic.ts';
import { LINES, type SubwayLine } from '@/lib/subway.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import type { AlsoRoute } from '@/lib/alert-input.ts';
import { busNames } from '@/lib/alerts-summary.ts';
import { canNext, offMatches, offMinutes, transferPicks, xferNext, xferNo, xferPrev, xferStart, type LegDest, type OffItem, type Transfer, type XferStep } from '@/lib/routine-transfer.ts';
import { findMySeq, type RouteStop } from '@/lib/bus-position.ts';
import { backLeg, backText, goRides, reverseAlso, reverseGoBus, reverseSubwayRide, turnedLabel, type Turned } from '@/lib/routine-reverse.ts';
import { byDistance, formatDist } from '@/lib/geo.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import PassGate from './PassGate.tsx';
import UpgradeLink from './UpgradeLink.tsx';
import { Bell, Briefcase, Bus, Check, Clock, Copy, Flag, Footprints, MapPin, Repeat, Route, Search, Shuffle, Star, Sun, Sunset, TrainFront } from 'lucide-react';
import { track } from '@/lib/track.ts';
import { forgetMyRoutines } from '@/lib/routine.ts';

type Place = { kind: 'bus'; f: Favorite } | { kind: 'subway'; f: SubwayFav };
type What = { kind: 'bus'; a: Arrival } | { kind: 'subway'; lineId: string; updn: string; heading: string; label: string };
/** ④ 갈아타요: where I get off the first ride, where and what I take next, the walk between (lib/routine-transfer.ts). */
type Off = Transfer['off'];
type Xfer = { on: boolean; off: Off | null; place: Place | null; what: What | null; walk: number; dest: Transfer['dest'] | null };
const NO_XFER: Xfer = { on: false, off: null, place: null, what: null, walk: 4, dest: null };
type Draft = { days: number; startTime: string; endTime: string; skipHolidays: boolean; place: Place | null; what: What | null; walk: number; xfer: Xfer;
  dest: LegDest | null; also: AlsoRoute[] }; // dest: where a straight leg gets off (changing: xfer.dest); also: more buses at the stop
const START: Record<'go' | 'back', Draft> = {
  go: { days: 31, startTime: '07:30', endTime: '09:00', skipHolidays: true, place: null, what: null, walk: 5, xfer: NO_XFER, dest: null, also: [] },
  back: { days: 31, startTime: '18:00', endTime: '19:30', skipHolidays: true, place: null, what: null, walk: 5, xfer: NO_XFER, dest: null, also: [] },
};
const LABEL = { go: 'alerts.routine.go', back: 'alerts.routine.back' } as const;
const WHEN = { go: 'alerts.routine.whenGo', back: 'alerts.routine.whenBack' } as const;
const LEAD = { go: 'alerts.routine.leadGo', back: 'alerts.routine.leadBack' } as const;
type Mode = 'subway' | 'bus' | 'all'; // 무엇을 타세요?: which favorites ② lists
/** "오전 07:30" for a "07:30" time. */
const ampm = (t: string, tr: Tr) => { const h = Number(t.slice(0, 2)); return tr(h < 12 ? 'alerts.time.am' : 'alerts.time.pm', { t: `${String(h % 12 || 12).padStart(2, '0')}:${t.slice(3, 5)}` }); };
/** "4호선 총신대입구 방면". */
const lineLabel = (lineName: string, heading: string, t: Tr) => `${lineName} ${t('alerts.toward', { name: heading })}`.trim();

/** A bus's button: which way it goes too, where its route passes the stop twice. */
const busText = (a: Arrival, t: Tr) => (a.twice ? `${a.routeName} · ${t('alerts.toward', { name: stopLabel(a.routeDestName) })}` : a.routeName);

/** The transfer as the API takes it, null when not changing or not finished picking. */
function transferBody(x: Xfer) {
  if (!x.on || !x.off || !x.place || !x.what) return null;
  const next = x.what.kind === 'bus' && x.place.kind === 'bus'
    ? { kind: 'bus', region: x.place.f.region, stationId: x.place.f.id, stationName: x.place.f.name, routeId: String(x.what.a.routeId), routeName: x.what.a.routeName, staOrder: x.what.a.staOrder }
    : x.what.kind === 'subway' && x.place.kind === 'subway' ? { kind: 'subway', name: x.place.f.name, lineId: x.what.lineId, updn: x.what.updn, heading: x.what.heading } : null;
  return next && { off: x.off, walk: x.walk, next, ...(x.dest ? { dest: x.dest } : {}) };
}

const body = (d: Draft) => d.what?.kind === 'bus' && d.place?.kind === 'bus'
  ? { kind: 'bus', transfer: transferBody(d.xfer), dest: d.xfer.on ? null : d.dest, alert: { region: d.place.f.region, stationId: d.place.f.id, stationName: d.place.f.name, routeId: d.what.a.routeId, routeName: d.what.a.routeName,
      staOrder: d.what.a.staOrder, threshold: DEFAULT_STOPS, days: d.days, startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays, alsoRoutes: d.also } }
  : d.what?.kind === 'subway' && d.place?.kind === 'subway'
    ? { kind: 'subway', transfer: transferBody(d.xfer), dest: d.xfer.on ? null : d.dest, alert: { name: d.place.f.name, lineId: d.what.lineId, updn: d.what.updn, heading: d.what.heading, days: d.days,
        startTime: d.startTime, endTime: d.endTime, leadMin: d.walk, skipHolidays: d.skipHolidays } }
    : null;

/** Editing: a saved leg back as a draft (place and route rebuilt from what its alert watches, so they show as picked). */
const draftOf = (l: SetLeg, t: Tr): Draft => ({
  days: l.days, startTime: l.startTime, endTime: l.endTime, skipHolidays: l.skipHolidays, walk: l.walkMin ?? 5,
  place: l.kind === 'bus' ? { kind: 'bus', f: { region: l.region!, id: l.stationId!, name: l.stationName! } as Favorite } : { kind: 'subway', f: { name: l.target } as SubwayFav },
  what: l.kind === 'bus' ? { kind: 'bus', a: { routeId: Number(l.routeId), routeName: l.routeName!, staOrder: l.staOrder! } as Arrival }
    : { kind: 'subway', lineId: l.lineId!, updn: l.updn!, heading: l.heading!, label: lineLabel(LINES[l.lineId!]?.name ?? '', l.heading!, t) },
  xfer: l.transfer ? xferOf(l.transfer, t) : NO_XFER, dest: l.dest ?? null, also: l.alsoRoutes ?? [],
});

function xferOf(t: Transfer, tr: Tr): Xfer {
  const n = t.next;
  return { on: true, off: t.off, walk: t.walk, dest: t.dest ?? null,
    place: n.kind === 'bus' ? { kind: 'bus', f: { region: n.region, id: n.stationId, name: n.stationName } as Favorite } : { kind: 'subway', f: { name: n.name } as SubwayFav },
    what: n.kind === 'bus' ? { kind: 'bus', a: { routeId: Number(n.routeId), routeName: n.routeName, staOrder: n.staOrder } as Arrival }
      : { kind: 'subway', lineId: n.lineId, updn: n.updn, heading: n.heading, label: lineLabel(LINES[n.lineId]?.name ?? '', n.heading, tr) } };
}

const json = (url: string) => fetch(url).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

/** ④: where the first ride can drop me — the bus route's stops after mine (with places), or every station ahead on that line. */
function useOffs(d: Draft, on: boolean): OffItem[] | null {
  const [list, setList] = useState<OffItem[] | null>(null);
  const key = d.what?.kind === 'bus' ? `b${d.what.a.routeId}:${d.what.a.staOrder}` : d.what ? `s${d.what.lineId}${d.what.updn}${d.place?.f.name}` : '';
  useEffect(() => {
    setList(null);
    if (!on || !key || !d.what || !d.place) return;
    let alive = true;
    const w = d.what, board = d.place.f.name;
    (w.kind === 'bus'
      ? Promise.all([json(`/api/routes/${w.a.routeId}/stops`), json(`/api/routes/${w.a.routeId}/hubs`).catch(() => ({}))]).then(([j, h]) => {
        const hub = new Map(((h.data ?? []) as { id: string; routes: number; lines: string[] }[]).map(x => [x.id, x])); // no hubs: a plain list
        const stops = (j.data ?? []) as RouteStop[], mine = findMySeq(stops, (d.place as Place & { kind: 'bus' }).f.id, w.a.staOrder) ?? w.a.staOrder;
        return stops.filter(s => s.seq > Math.max(mine, w.a.staOrder)).map(s => ({ name: s.name, seq: s.seq, lng: s.x, lat: s.y, // > staOrder: lib/routine-transfer.ts
          n: s.seq - mine, lines: hub.get(s.id)?.lines ?? [], routes: hub.get(s.id)?.routes ?? null }));
      })
      : json(`/api/subway/ride-stops?${new URLSearchParams({ line: w.lineId, updn: w.updn, board })}`)
        .then(j => ((j.stops ?? []) as string[]).map((name, i) => ({ name, seq: null, lng: 0, lat: 0, n: i + 1, lines: (j.lines?.[name] ?? []) as string[], routes: null }))) // place looked up when picked
    ).then(l => alive && setList(l), () => alive && setList([]));
    return () => { alive = false; };
  }, [on, key]); // eslint-disable-line react-hooks/exhaustive-deps -- once per first ride
  return list;
}

/** ④ 어디까지: where a ride (the changed-to one, or the first when going straight) goes after I board it — the bus route's stops past the change stop, or the stations ahead on that line. */
function useDests(p: Place | null, w: What | null, on: boolean): OffItem[] | null {
  const [list, setList] = useState<OffItem[] | null>(null);
  const key = p?.kind === 'bus' && w?.kind === 'bus' ? `b${w.a.routeId}:${p.f.id}` : p?.kind === 'subway' && w?.kind === 'subway' ? `s${w.lineId}${w.updn}${p.f.name}` : '';
  useEffect(() => {
    setList(null);
    if (!on || !key || !p || !w) return;
    let alive = true;
    const load: Promise<OffItem[]> = p.kind === 'bus' && w.kind === 'bus'
      ? json(`/api/routes/${w.a.routeId}/stops`).then(j => {
        const stops = (j.data ?? []) as RouteStop[], mine = findMySeq(stops, p.f.id, w.a.staOrder ?? null);
        return mine === null ? [] : stops.filter(s => s.seq > mine).map(s => ({ name: s.name, seq: s.seq, lng: s.x, lat: s.y, n: s.seq - mine, lines: [], routes: null }));
      })
      : w.kind === 'subway' ? json(`/api/subway/ride-stops?${new URLSearchParams({ line: w.lineId, updn: w.updn, board: p.f.name })}`)
        .then(j => ((j.stops ?? []) as string[]).map((name, i) => ({ name, seq: null, lng: 0, lat: 0, n: i + 1, lines: (j.lines?.[name] ?? []) as string[], routes: null })))
        : Promise.resolve([]);
    load.then(l => alive && setList(l), () => alive && setList([]));
    return () => { alive = false; };
  }, [on, key]); // eslint-disable-line react-hooks/exhaustive-deps -- once per next ride
  return list;
}

/** Line badges for a place to get off: its subway lines (short names), else how many bus routes stop there. */
function OffBadges({ o, max = 4 }: { o: OffItem; max?: number }) {
  const t = useT();
  const lang = useLang();
  if (!o.lines.length && (o.routes ?? 0) < 8) return null;
  return (
    <span className="rb-xbadges">
      {o.lines.slice(0, max).map(id => <i key={id} style={{ background: LINES[id]?.color }}>{lineMark(LINES[id]?.name ?? '', lang)}</i>)}
      {o.lines.length > max && <i className="more">+{o.lines.length - max}</i>}
      {!o.lines.length && <i className="bus">{t('alerts.routine.busRoutes', { n: o.routes ?? 0 })}</i>}
    </span>
  );
}

/** ④ the whole list to pick from (where I get off, or where the next ride goes): search by name or line, then numbered rows. */
function PlaceList({ items, kind, label, picked, onPick }: { items: OffItem[]; kind: 'bus' | 'subway'; label: string; picked: (o: OffItem) => boolean; onPick: (o: OffItem) => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const shown = items.filter(o => offMatches(o, q.trim()));
  return (
    <>
      <input className="rb-xsearch" type="search" value={q} onChange={e => setQ(e.target.value)} enterKeyHint="search"
        placeholder={t('alerts.routine.search', { n: items.length })} aria-label={label} />
      <div className="rb-xlist">
        {shown.map(o => (
          <button key={`${o.seq ?? ''}${o.name}`} className="rb-xrow" aria-pressed={picked(o)} onClick={() => onPick(o)}>
            <span className="rb-xno">{o.n}</span><span className="grow"><b>{stopLabel(o.name)}</b></span><OffBadges o={o} max={2} />
            <small>{t('alerts.routine.aboutMin', { n: offMinutes(kind, o.n) })}</small><i className="rb-radio" />
          </button>
        ))}
        {!shown.length && <p className="muted rb-xnone">{t('alerts.routine.noMatch', { q: q.trim() })}</p>}
      </div>
    </>
  );
}

type Near = Place & { dist: number };
/** ④: subway stations and bus stops a short walk from where I get off (stations first). */
function useNear(off: Off | null): Near[] | null {
  const [list, setList] = useState<Near[] | null>(null);
  useEffect(() => {
    setList(null);
    if (!off?.lat) return;
    let alive = true;
    const at = `${off.lng},${off.lat}`;
    Promise.all([json(`/api/subway/stations?near=${at}`).catch(() => ({})), json(`/api/stations?near=${at}&r=1000`).catch(() => ({}))]).then(([s, b]) => {
      if (!alive) return;
      const subway = ((s.stations ?? []) as (SubwayFav & { dist: number })[]).filter(x => x.dist <= 700).map(f => ({ kind: 'subway' as const, f, dist: f.dist }));
      const bus = byDistance(off, (b.stations ?? []) as Favorite[]).filter(x => x.dist <= 500).slice(0, 8).map(({ dist, ...f }) => ({ kind: 'bus' as const, f, dist }));
      setList([...subway, ...bus]);
    });
    return () => { alive = false; };
  }, [off?.name, off?.lat]); // eslint-disable-line react-hooks/exhaustive-deps -- once per get-off place
  return list;
}

/** Minutes to walk to the next ride: straight line × 1.3 at 75 m a minute, plus stairs and gates for a train (changing lines ≈ 4). */
const walkGuess = (dist: number, train: boolean) => Math.min(30, Math.max(train ? 4 : 2, Math.round((dist * 1.3) / 75) + (train ? 3 : 1)));

/** What can be picked at a place: the routes at the stop, or each line's directions at the station (from the arrival APIs). */
function useChoices(place: Place | null): What[] | null {
  const t = useT();
  const [list, setList] = useState<What[] | null>(null);
  useEffect(() => {
    setList(null);
    if (!place) return;
    let alive = true;
    const url = place.kind === 'bus' ? `/api/stations/${place.f.region}/${place.f.id}/arrivals` : `/api/subway/arrivals?name=${encodeURIComponent(place.f.name)}`;
    fetch(url).then(r => r.json()).then(d => {
      if (!alive) return;
      setList(place.kind === 'bus'
        ? ((d.arrivals ?? []) as Arrival[]).map(a => ({ kind: 'bus' as const, a }))
        : ((d.lines ?? []) as SubwayLine[]).flatMap(l => l.directions.map(x => ({ kind: 'subway' as const, lineId: l.id, updn: x.updn, heading: x.heading, label: lineLabel(l.name, x.heading, t) }))));
    }, () => alive && setList([]));
    return () => { alive = false; };
  }, [place?.kind, place?.f.name, place?.kind === 'bus' ? place.f.id : '']); // eslint-disable-line react-hooks/exhaustive-deps -- once per place
  return list;
}

type Rev = { text: string; back: Pick<Draft, 'place' | 'what' | 'dest' | 'xfer' | 'also'> };
const placeOf = (t: Turned): Place => (t.kind === 'bus' ? { kind: 'bus', f: { region: t.region, id: t.board.id, name: t.board.name } as Favorite }
  : { kind: 'subway', f: { name: t.board } as SubwayFav });
const whatOf = (t: Turned, tr: Tr): What => (t.kind === 'bus' ? { kind: 'bus', a: { routeId: Number(t.routeId), routeName: t.routeName, staOrder: t.board.seq } as Arrival }
  : { kind: 'subway', lineId: t.lineId, updn: t.updn, heading: t.heading, label: turnedLabel(t, tr) });
/** A bus stop the save will accept: in our stop list (lib/routine-save.ts checks stations), within 1 km of where the route has it. */
const knownStop = async (t: Turned) => t.kind === 'subway'
  || ((await json(`/api/stations?near=${t.board.x},${t.board.y}&r=1000`)).stations as { region: string; id: string }[]).some(s => s.region === t.region && s.id === t.board.id);

/** 퇴근 ①: the way out turned around (lib/routine-reverse.ts) — null while loading, or when it has no end or can't be turned. */
function useReverse(go: Draft, on: boolean): Rev | null {
  const t = useT();
  const [rev, setRev] = useState<Rev | null>(null);
  const rides = on ? goRides(go) : null;
  const key = rides ? `${JSON.stringify(rides)}:${go.xfer.walk}:${JSON.stringify(go.also)}` : '';
  useEffect(() => {
    setRev(null);
    if (!rides) return;
    let alive = true;
    (async () => {
      const turned = await Promise.all(rides.map(async (r): Promise<Turned | null> => {
        if (r.kind === 'subway') { const t = reverseSubwayRide(r); return t && { kind: 'subway', ...t }; }
        const t = reverseGoBus(((await json(`/api/routes/${r.routeId}/stops`)).data ?? []) as RouteStop[], r);
        return t && { kind: 'bus', region: r.region, routeId: r.routeId, routeName: r.routeName, ...t };
      }));
      if (!turned.every(Boolean) || !(await Promise.all((turned as Turned[]).map(knownStop))).every(Boolean)) return; // no card
      const b = backLeg(turned as Turned[]), c = b.change;
      if (c && c.off.seq === null) { // a station's place, for the server's check and the nearby list
        const j = await json(`/api/subway/stations/search?q=${encodeURIComponent(c.off.name)}`);
        const st = ((j.stations ?? []) as SubwayFav[]).find(s => s.name === c.off.name);
        if (!st) return;
        c.off = { ...c.off, lng: st.lng, lat: st.lat };
      }
      const xfer: Xfer = c ? { on: true, off: c.off, place: placeOf(c.next), what: whatOf(c.next, t), walk: go.xfer.walk, dest: b.dest } : NO_XFER;
      // A straight way out's extra buses come back too when they board where the own route's way back does (a changing
      // way out rides them second on the way back, where a leg takes one bus).
      const r0 = rides[0], f = b.first, stopId = go.place?.kind === 'bus' ? go.place.f.id : null;
      const offAt = rides.length === 1 && r0.kind === 'bus' && r0.to.seq !== null && go.also.length
        ? (((await json(`/api/routes/${r0.routeId}/stops`)).data ?? []) as RouteStop[]).find(s => s.seq === r0.to.seq) : undefined;
      const also = offAt && f.kind === 'bus' && stopId !== null ? (await Promise.all(go.also.map(async a => {
        const t = reverseAlso(((await json(`/api/routes/${a.routeId}/stops`)).data ?? []) as RouteStop[], { id: stopId, seq: a.staOrder }, offAt, f.board.id);
        return t && { routeId: a.routeId, routeName: a.routeName, staOrder: t.board.seq };
      }).map(p => p.catch(() => null)))).filter(a => a !== null) : [];
      if (alive) setRev({ text: backText(b, t, also.length), back: { place: placeOf(b.first), what: whatOf(b.first, t), xfer, dest: c ? null : b.dest, also } });
    })().catch(() => {}); // no card
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- once per way out
  return rev;
}

/** edit: the legs of the set being changed; saving replaces the set (PUT), keeping its number.
 *  prefill: a pre-populated leg; saving creates a new set (POST). A 'go' one (길찾기) jumps from step 0 straight to 퇴근, a 'back' one waits there. */
export default function RoutineBuilder({ edit, prefill: pre, onClose, onSaved }: { edit?: SetLeg[]; prefill?: SetLeg; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  useStopNames();
  const lang = useLang();
  const prefill = pre?.leg === 'go' ? pre : undefined;
  const [leg, setLeg] = useState<'go' | 'back'>('go');
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [sub, setSub] = useState<XferStep>('ask'); // ④'s page (lib/routine-transfer.ts)
  const [drafts, setDrafts] = useState(() => {
    const of = (k: 'go' | 'back') => {
      if (pre?.leg === k) return draftOf(pre, t);
      const l = edit?.find(x => x.leg === k);
      return l ? draftOf(l, t) : START[k];
    };
    return { go: of('go'), back: of('back') };
  });
  const [mode, setMode] = useState<Mode>('all');
  const [placeQ, setPlaceQ] = useState('');
  const [foundBus, setFoundBus] = useState<Favorite[] | null>(null);
  const [foundSub, setFoundSub] = useState<SubwayFav[] | null>(null);
  const [nearPlaces, setNearPlaces] = useState<Near[]>([]);
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const geo = useGeo();
  const push = usePush();
  const d = drafts[leg], go = drafts.go;
  const set = (p: Partial<Draft>) => setDrafts(x => ({ ...x, [leg]: { ...x[leg], ...p } }));
  const busAll = useFavorites() ?? [], subwayAll = useSubwayFavorites() ?? [];
  const bus = mode === 'subway' ? [] : busAll, subway = mode === 'bus' ? [] : subwayAll;

  // Step 1: nearby stops/stations for users who don't have favorites yet.
  useEffect(() => {
    if (step !== 1 || !geo.pos || nearPlaces.length) return;
    let alive = true;
    const at = `${geo.pos.lng},${geo.pos.lat}`;
    Promise.all([
      json(`/api/subway/stations?near=${at}`).catch(() => ({})),
      json(`/api/stations?near=${at}&r=600`).catch(() => ({})),
    ]).then(([s, b]) => {
      if (!alive) return;
      const sub = ((s.stations ?? []) as (SubwayFav & { dist: number })[]).slice(0, 3).map(f => ({ kind: 'subway' as const, f, dist: f.dist }));
      const bs = byDistance(geo.pos!, (b.stations ?? []) as Favorite[]).slice(0, 5).map(({ dist, ...f }) => ({ kind: 'bus' as const, f, dist }));
      setNearPlaces([...sub, ...bs]);
    });
    return () => { alive = false; };
  }, [step, geo.pos?.lat, geo.pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 1: live search across all stops & stations so users aren't limited to favorites.
  const city = searchCity(geo.pos);
  useEffect(() => {
    const q = placeQ.trim();
    if (step !== 1 || !q) { setFoundBus(null); setFoundSub(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      Promise.all([
        mode !== 'subway' ? json(`/api/stations/search?q=${encodeURIComponent(q)}${city}`).catch(() => ({})) : Promise.resolve({}),
        mode !== 'bus' ? json(`/api/subway/stations/search?q=${encodeURIComponent(q)}${city}`).catch(() => ({})) : Promise.resolve({}),
      ]).then(([b, s]) => {
        if (!alive) return;
        setFoundBus(((b.stations ?? []) as Favorite[]).slice(0, 8));
        setFoundSub(((s.stations ?? []) as SubwayFav[]).slice(0, 6));
      });
    }, 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [step, placeQ, mode, city]);
  const choices = useChoices(step === 2 ? d.place : null);
  const x = d.xfer, setX = (p: Partial<Xfer>) => set({ xfer: { ...x, ...p } });
  const offs = useOffs(d, step === 3 && x.on);
  const near = useNear(step === 3 && x.on ? x.off : null);
  const xChoices = useChoices(step === 3 && x.on ? x.place : null);
  const rev = useReverse(go, leg === 'back' && step === 1 && !d.place);
  const dests = useDests(x.on ? x.place : d.place, x.on ? x.what : d.what, step === 3 && sub === 'dest');
  const picks = offs ? transferPicks(offs) : [];
  const isOff = (o: OffItem) => x.off?.name === o.name && x.off?.seq === o.seq;
  const isDest = (o: OffItem) => x.dest?.name === o.name && x.dest?.seq === o.seq;
  const isNear = (n: Near) => x.place?.kind === n.kind && x.place.f.name === n.f.name && (n.kind !== 'bus' || (x.place.f as Favorite).id === n.f.id);
  const after = { place: null, what: null, dest: null }; // a new get-off place: where and what I take next start over
  const offTap = useRef(0); // a later tap (or 이전) while a station's place loads: that lookup is dropped
  async function pickOff(item: OffItem) {
    if (isOff(item)) return setSub('place');
    const o: Off = { name: item.name, seq: item.seq, lng: item.lng, lat: item.lat };
    setX({ off: o, ...after });
    if (o.lat) return setSub('place');
    const tap = ++offTap.current;
    const j = await json(`/api/subway/stations/search?q=${encodeURIComponent(o.name)}`).catch(() => null); // subway stops come without a place
    if (tap !== offTap.current) return;
    const st = ((j?.stations ?? []) as SubwayFav[]).find(s => s.name === o.name);
    if (st) set({ xfer: { ...x, off: { ...o, lng: st.lng, lat: st.lat }, ...after } });
    setSub('place');
  }
  const pickNear = (n: Near) => {
    if (!isNear(n)) setX({ place: { kind: n.kind, f: n.f } as Place, what: null, dest: null, walk: walkGuess(n.dist, n.kind === 'subway') });
    setSub('what');
  };
  const pickWhat = (w: What) => { if (!sameX(w)) setX({ what: w, dest: null }); setSub('dest'); };
  const pickDest = (o: OffItem | null) => { setX({ dest: o && { name: o.name, seq: o.seq } }); setSub('walk'); };
  // going straight: the first ride's end; 출근 moves on to 퇴근, 퇴근 stays for 설정 완료 (a tap never saves)
  const pickEnd = (o: OffItem | null) => { set({ dest: o && { name: o.name, seq: o.seq } }); if (leg === 'go') leaveLeg(); };
  const isEnd = (o: OffItem) => d.dest?.name === o.name && d.dest?.seq === o.seq;
  // the line or route I'm already on isn't something to change to
  const other = (w: What) => !(w.kind === 'bus' && d.what?.kind === 'bus' ? w.a.routeId === d.what.a.routeId : w.kind === 'subway' && d.what?.kind === 'subway' && w.lineId === d.what.lineId);
  const sameX = (w: What) => (x.what?.kind === 'bus' && w.kind === 'bus' ? sameBus(w.a, x.what.a)
    : x.what?.kind === 'subway' && w.kind === 'subway' ? x.what.lineId === w.lineId && x.what.updn === w.updn : false);

  async function save(withBack: boolean) {
    setBusy(true); setError(null);
    if (push.state === 'off') await push.enable();
    const r = await fetch(edit ? `/api/routines/sets/${edit[0].setNo}` : '/api/routines/sets', { method: edit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ go: body(drafts.go), back: withBack ? body(drafts.back) : null }) }).catch(() => null);
    setBusy(false);
    if (r?.ok && !edit) track('routine_create', { back: withBack, transfer: !!(drafts.go.xfer.on || (withBack && drafts.back.xfer.on)) });
    if (r?.ok) { forgetMyRoutines(); buzz(); onSaved(); return; }
    const j = await r?.json().catch(() => null);
    setError({ text: j?.error ?? t('alerts.err.save'), upgrade: j?.upgrade === true });
  }
  const pickPlace = (p: Place) => set({ place: p, what: null, walk: p.f.walkMin ?? d.walk, xfer: NO_XFER, dest: null, also: [] });
  const isAlso = (w: What) => w.kind === 'bus' && d.also.some(x => sameBus(w.a, x));
  const taken = (w: What) => w.kind === 'bus' && (same(w) || (d.what?.kind === 'bus' && d.what.a.routeId === w.a.routeId) || d.also.some(x => x.routeId === w.a.routeId)); // its other way replaces it
  // Buses: the first pick is the leg's own route; more buses at the stop toggle into also (up to MAX_ALSO). Tapping the own route
  // again hands its place to the first extra bus. Changing the own route starts the get-off place over (it is that route's stop).
  const pickRide = (w: What) => {
    if (w.kind !== 'bus' || d.what?.kind !== 'bus') return !same(w) && set({ what: w, xfer: NO_XFER, dest: null, also: [] });
    if (isAlso(w)) return set({ also: d.also.filter(x => x.routeId !== w.a.routeId) });
    if (!same(w) && w.a.routeId === d.what.a.routeId) return set({ what: w, xfer: NO_XFER, dest: null }); // a leg goes one way
    const rest = d.also.filter(x => x.routeId !== w.a.routeId);
    if (!same(w)) return rest.length < MAX_ALSO && set({ also: [...rest, { routeId: w.a.routeId, routeName: w.a.routeName, staOrder: w.a.staOrder }] });
    const next = d.also[0] && choices?.find(c => c.kind === 'bus' && sameBus(c.a, d.also[0]));
    if (next) set({ what: next, also: d.also.slice(1), xfer: NO_XFER, dest: null });
  };
  const same = (w: What) => (d.what?.kind === 'bus' && w.kind === 'bus' ? sameBus(w.a, d.what.a)
    : d.what?.kind === 'subway' && w.kind === 'subway' ? d.what.lineId === w.lineId && d.what.updn === w.updn : false);
  const where = (x: Draft) => x.place ? (x.place.kind === 'bus' ? favLabel(x.place.f) : subwayFavLabel(x.place.f)) : '';
  const which = (x: Draft) => (x.what ? (x.what.kind === 'bus' ? busNames(x.what.a.routeName, x.also, t) : x.what.label) : '')
    + (transferBody(x.xfer) ? ` ${t('alerts.routine.changeAt', { off: stopLabel(x.xfer.off!.name) })}` : '');
  const leaveLeg = () => { if (leg === 'go') { setLeg('back'); setStep(0); } else save(true); };
  const back = () => {
    setError(null); offTap.current++;
    const prev = step === 3 ? xferPrev(sub, x.on) : null;
    if (prev) setSub(prev);
    else if (step > 0) setStep((step - 1) as 0 | 1 | 2);
    else if (leg === 'back') { setLeg('go'); setStep(prefill ? 0 : 3); if (!prefill) setSub(xferStart(go.xfer.on, true)); } else onClose();
  };
  const next = () => {
    setError(null);
    if (prefill && leg === 'go' && step === 0 && go.place && go.what) { setLeg('back'); setStep(0); return; }
    if (step === 3) { const n = xferNext(sub, x.on); if (n) setSub(n); else leaveLeg(); return; }
    if (step === 2) setSub(xferStart(x.on, false));
    setStep((step + 1) as 1 | 2 | 3);
  };
  const leaving = step === 3 && xferNext(sub, x.on) === null; // ④'s last page: 다음 goes to 퇴근, or saves
  const ok = step === 0 ? !!d.days && d.startTime < d.endTime : step === 1 ? !!d.place : step === 2 ? !!d.what
    : canNext(sub, { on: x.on, off: !!x.off, place: !!x.place, what: !!x.what }) && (!leaving || !x.on || !!transferBody(x));
  const end = x.on // ④ 어디까지: the changed-to ride, or the first ride going straight
    ? { what: x.what, label: x.what ? (x.what.kind === 'bus' ? t('alerts.busNo', { n: x.what.a.routeName }) : x.what.label) : '', at: x.place?.f.name ?? '', dest: x.dest, picked: isDest, pick: pickDest }
    : { what: d.what, label: which({ ...d, xfer: NO_XFER }), at: d.place?.f.name ?? '', dest: d.dest, picked: isEnd, pick: pickEnd };
  const xWhat = x.what ? (x.what.kind === 'bus' ? t('alerts.busNo', { n: x.what.a.routeName }) : x.what.label) : '';
  const xTitle = t(({ ask: 'alerts.routine.tAsk', off: 'alerts.routine.tOff', place: 'alerts.routine.tPlace',
    what: x.place?.kind === 'subway' ? 'alerts.routine.tWhich' : 'alerts.routine.tXBus', dest: 'alerts.routine.tDest', walk: 'alerts.routine.tWalk' } as const)[sub]);
  const xLead = { ask: t('alerts.routine.lAsk'), off: t('alerts.routine.lOff'),
    place: t('alerts.routine.lPlace', { name: stopLabel(x.off?.name ?? '') }), what: t('alerts.routine.lWhat', { name: stopLabel(x.place?.f.name ?? '') }),
    dest: t(x.on ? 'alerts.routine.lDestX' : 'alerts.routine.lDest'), walk: t('alerts.routine.lWalk') }[sub];
  const title = rich(step === 0 ? t(WHEN[leg]) : step === 1 ? t('alerts.routine.tBoard')
    : step === 3 ? xTitle : d.place?.kind === 'bus' ? t('alerts.routine.tBus') : t('alerts.routine.tWhich'));
  const lead = step === 0 ? t(LEAD[leg]) : step === 1 ? t('alerts.routine.lBoard') : step === 3 ? (x.on && xferNo(sub) ? t('alerts.routine.xferStep', { i: xferNo(sub)!, lead: xLead }) : xLead)
    : d.place?.kind === 'bus' ? t('alerts.routine.routesHere') : t('alerts.routine.linesHere');

  return (
    <Sheet label={t(edit ? 'alerts.routine.editLabel' : 'alerts.routine.makeLabel')} full onClose={onClose}>
      <PassGate onClose={onClose} skip={!!edit}>
      <div className="rb-hero">
        <div className="rb-brand"><MapPin size={16} aria-hidden /> Tayou</div>
        <h2>{title}</h2>
        <p>{lead}</p>
        <div className="rb-steps" aria-label={t('alerts.routine.stepAria', { leg: t(LABEL[leg]), n: step + 1 })}>{[0, 1, 2, 3].map(i => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
      </div>
      <div className="rb-body">
        {step === 0 && (
          <>
            {leg === 'go' && prefill && (
              <div className="rb-card rb-sum"><Route size={20} aria-hidden />
                <span><b>{where(go)} · {which(go)}</b>{t('alerts.when.walk', { n: go.walk })}</span></div>
            )}
            {leg === 'back' && (
              <div className="rb-card rb-sum"><Sun size={20} aria-hidden />
                <span><b>{t('alerts.routine.go')} · {dayText(go.days, t)} {go.startTime}–{go.endTime}</b>{where(go)} · {which(go)} · {t('alerts.when.walk', { n: go.walk })}</span></div>
            )}
            <div className="rb-card">
              <div className="rb-ch"><Bell size={22} aria-hidden /><b>{t('alerts.routine.pickDays')}</b>
                {leg === 'back'
                  ? <button className="rb-r" onClick={() => set({ days: go.days, skipHolidays: go.skipHolidays })}>{t('alerts.routine.sameAsGo')} <Copy size={13} aria-hidden /></button>
                  : <button className="rb-r" onClick={() => set({ days: d.days === 127 ? 0 : 127 })}>{t('alerts.routine.all')} <Check size={13} aria-hidden /></button>}
              </div>
              <div className="af-presets" style={{ marginTop: 10 }} role="group" aria-label={t('alerts.form.days')}>
                {(['weekdays', 'daily', 'weekends'] as const).map((pr: DayPreset) => (
                  <button key={pr} type="button" className="pill tap-pill" aria-pressed={dayPresetOf(d.days) === pr}
                    onClick={() => set({ days: DAY_PRESETS[pr], ...(pr === 'weekends' ? { skipHolidays: false } : {}) })}>
                    {t(`alerts.days.${pr}`)}
                  </button>
                ))}
              </div>
              <div className="rb-days">{DAY_KEYS.map((x, i) => {
                const on = (d.days & (1 << i)) !== 0;
                return <button key={x} aria-pressed={on} onClick={() => set({ days: d.days ^ (1 << i) })}>{on && <Check size={13} aria-hidden />}{t(x)}</button>;
              })}</div>
              <label className="rb-check"><input type="checkbox" checked={d.skipHolidays} onChange={e => set({ skipHolidays: e.target.checked })} /> {t('alerts.skipHolidays')}</label>
            </div>
            <div className="rb-card">
              <div className="rb-ch"><Clock size={22} aria-hidden /><span><b>{t('alerts.routine.pickTime')}</b><small>{t('alerts.routine.timeNote')}</small></span></div>
              <div className="af-presets" style={{ marginTop: 10 }}>
                {ROUTINE_TIME_PRESETS[leg].map(p => (
                  <button key={`${p.startTime}-${p.endTime}`} type="button" className="pill tap-pill"
                    aria-pressed={d.startTime === p.startTime && d.endTime === p.endTime}
                    onClick={() => set({ startTime: p.startTime, endTime: p.endTime })}>
                    {p.startTime}~{p.endTime}
                  </button>
                ))}
              </div>
              <div className="rb-times">
                <label className="rb-t">{leg === 'go' ? <Sun size={20} aria-hidden /> : <Sunset size={20} aria-hidden />}<span>{ampm(d.startTime, t)}</span>
                  <input type="time" value={d.startTime} onChange={e => e.target.value && set({ startTime: e.target.value })} aria-label={t('alerts.startTime')} /></label>
                <span>~</span>
                <label className="rb-t end"><Sunset size={20} aria-hidden /><span>{ampm(d.endTime, t)}</span>
                  <input type="time" value={d.endTime} onChange={e => e.target.value && set({ endTime: e.target.value })} aria-label={t('alerts.endTime')} /></label>
              </div>
              {d.startTime >= d.endTime && <p className="error" style={{ margin: '8px 0 0' }}>{t('alerts.routine.timeOrder')}</p>}
            </div>
            {leg === 'go' && !prefill && (
              <div className="rb-card">
                <div className="rb-ch"><Briefcase size={22} aria-hidden /><span><b>{t('alerts.routine.what')}</b><small>{t('alerts.routine.whatNote')}</small></span></div>
                <div className="rb-modes">
                  <button className="subway" aria-pressed={mode === 'subway'} onClick={() => setMode('subway')}><TrainFront size={24} aria-hidden />{t('alerts.subway')}</button>
                  <button className="bus" aria-pressed={mode === 'bus'} onClick={() => setMode('bus')}><Bus size={24} aria-hidden />{t('alerts.bus')}</button>
                  <button className="fav" aria-pressed={mode === 'all'} onClick={() => setMode('all')}><Star size={24} aria-hidden />{rich(t('alerts.routine.allFavs'))}</button>
                </div>
              </div>
            )}
          </>
        )}
        {step === 1 && rev && (
          <div className="rb-card rb-rev">
            <div className="rb-ch"><Repeat size={22} aria-hidden /><span><b>{t('alerts.routine.revTitle')}</b><small>{rev.text}</small></span></div>
            <button className="btn" onClick={() => { set(rev.back); setStep(3); setSub(xferStart(rev.back.xfer.on, true)); }}>{t('alerts.routine.revGo')}</button>
          </div>
        )}
        {step === 1 && (
          <div className="rb-card">
            <div className="rb-ch"><MapPin size={22} aria-hidden /><b>{t(mode === 'bus' ? 'alerts.stop' : mode === 'subway' ? 'alerts.stationWord' : 'alerts.stopStation')}</b></div>
            <label className="qa-search" style={{ marginTop: 10 }}>
              <Search size={15} aria-hidden />
              <input type="search" value={placeQ} onChange={e => setPlaceQ(e.target.value)} enterKeyHint="search"
                placeholder={t('alerts.quickAdd.placeholder')} aria-label={t('alerts.quickAdd.placeholder')} />
            </label>
            {placeQ.trim() ? (
              <div className="rb-opts">
                {foundBus === null && foundSub === null && <div className="skeleton card-skel" />}
                {(foundSub ?? []).map(f => (
                  <button key={`fs${f.name}`} className="rb-opt" aria-pressed={d.place?.kind === 'subway' && d.place.f.name === f.name}
                    onClick={() => { pickPlace({ kind: 'subway', f }); setPlaceQ(''); }}>
                    <span className="rb-oic subway"><TrainFront size={20} aria-hidden /></span>
                    <span className="grow"><b>{stationLabel(f.name, lang)}</b><small>{f.lines?.map(l => lineName(l, lang)).join(' · ')}</small></span><i className="rb-radio" />
                  </button>
                ))}
                {(foundBus ?? []).map(f => (
                  <button key={`fb${f.region}:${f.id}`} className="rb-opt" aria-pressed={d.place?.kind === 'bus' && d.place.f.id === f.id}
                    onClick={() => { pickPlace({ kind: 'bus', f }); setPlaceQ(''); }}>
                    <span className="rb-oic bus"><Bus size={20} aria-hidden /></span>
                    <span className="grow"><b>{stopLabel(f.name)}</b><small>{[f.toward && t('alerts.toward', { name: stopToward(f)! }), f.mobile_no?.trim()].filter(Boolean).join(' · ') || t('alerts.stop')}</small></span><i className="rb-radio" />
                  </button>
                ))}
                {foundBus !== null && foundSub !== null && !foundBus.length && !foundSub.length && (
                  <p className="muted" style={{ margin: '10px 2px 0' }}>{t('alerts.routine.noMatch', { q: placeQ.trim() })}</p>
                )}
              </div>
            ) : (
              <>
                <div className="rb-opts">
                  {d.place && !(d.place.kind === 'bus' ? busAll.some(f => f.id === (d.place!.f as Favorite).id) : subwayAll.some(f => f.name === d.place!.f.name)) && (
                    <button className="rb-opt" aria-pressed onClick={next}> {/* filled from the way out (출근 반대로) or search, not a favorite */}
                      <span className={`rb-oic ${d.place.kind}`}>{d.place.kind === 'bus' ? <Bus size={20} aria-hidden /> : <TrainFront size={20} aria-hidden />}</span>
                      <span className="grow"><b>{stopLabel(d.place.f.name)}</b></span><i className="rb-radio" />
                    </button>
                  )}
                  {bus.map(f => (
                    <button key={`b${f.region}:${f.id}`} className="rb-opt" aria-pressed={d.place?.kind === 'bus' && d.place.f.id === f.id} onClick={() => pickPlace({ kind: 'bus', f })}>
                      <span className="rb-oic bus"><Bus size={20} aria-hidden /></span><span className="grow"><b>{favLabel(f)}</b><small>{[f.toward && t('alerts.toward', { name: stopToward(f)! }), f.mobile_no?.trim()].filter(Boolean).join(' · ') || stopLabel(f.name)}</small></span><i className="rb-radio" />
                    </button>
                  ))}
                  {subway.map(f => (
                    <button key={`s${f.name}`} className="rb-opt" aria-pressed={d.place?.kind === 'subway' && d.place.f.name === f.name} onClick={() => pickPlace({ kind: 'subway', f })}>
                      <span className="rb-oic subway"><TrainFront size={20} aria-hidden /></span><span className="grow"><b>{subwayFavLabel(f)}</b><small>{f.lines?.map(l => lineName(l, lang)).join(' · ')}</small></span><i className="rb-radio" />
                    </button>
                  ))}
                </div>
                {nearPlaces.filter(n => mode === 'all' || n.kind === mode).length > 0 && (
                  <>
                    <div className="rb-xsec">{t('alerts.quickAdd.near')}</div>
                    <div className="rb-opts">
                      {nearPlaces.filter(n => mode === 'all' || n.kind === mode).map(n => (
                        <button key={`np-${n.kind}-${n.kind === 'bus' ? n.f.id : n.f.name}`} className="rb-opt"
                          aria-pressed={d.place?.kind === n.kind && (n.kind === 'bus' ? (d.place.f as Favorite).id === n.f.id : d.place.f.name === n.f.name)}
                          onClick={() => pickPlace(n.kind === 'bus' ? { kind: 'bus', f: n.f } : { kind: 'subway', f: n.f })}>
                          <span className={`rb-oic ${n.kind}`}>{n.kind === 'bus' ? <Bus size={20} aria-hidden /> : <TrainFront size={20} aria-hidden />}</span>
                          <span className="grow"><b>{n.kind === 'bus' ? stopLabel(n.f.name) : stationLabel(n.f.name, lang)}</b>
                            <small>{formatDist(n.dist)}</small></span><i className="rb-radio" />
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {!bus.length && !subway.length && !nearPlaces.length && (
                  <p className="muted" style={{ margin: '10px 2px 0' }}>{t('alerts.routine.searchOrFav')}</p>
                )}
              </>
            )}
          </div>
        )}
        {step === 2 && (
          <>
            <div className="rb-card">
              <div className="rb-ch"><Route size={22} aria-hidden /><span><b>{t(d.place?.kind === 'bus' ? 'alerts.routine.pickRoute' : 'alerts.routine.pickDir')}</b><small>{where(d)}</small></span></div>
              {choices === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !choices.length ? <p className="muted">{t('alerts.routine.loadFail')}</p> : (
                <div className="rb-chips">
                  {choices.map(w => (
                    <button key={w.kind === 'bus' ? `${w.a.routeId}-${w.a.staOrder}` : `${w.lineId}${w.updn}`} aria-pressed={same(w) || isAlso(w)} onClick={() => pickRide(w)}
                      disabled={w.kind === 'bus' && d.what?.kind === 'bus' && !taken(w) && d.also.length >= MAX_ALSO}>
                      {w.kind === 'bus' ? busText(w.a, t) : w.label}
                    </button>
                  ))}
                </div>
              )}
              {d.place?.kind === 'bus' && !!choices?.length && <p className="muted" style={{ marginTop: 10, fontSize: 13 }}>{t('alerts.routine.moreBuses', { n: MAX_ALSO + 1 })}</p>}
            </div>
            <div className="rb-card">
              <div className="rb-ch"><Footprints size={22} aria-hidden /><span><b>{t('alerts.routine.walkQ')}</b><small>{t(d.place?.kind === 'bus' ? 'alerts.routine.walkNoteBus' : 'alerts.routine.walkNoteTrain')}</small></span></div>
              <div className="rb-walk">
                <button onClick={() => set({ walk: Math.max(1, d.walk - 1) })} aria-label={t('alerts.routine.minus')}>−</button>
                <b>{t('alerts.min', { n: d.walk })}</b>
                <button onClick={() => set({ walk: Math.min(30, d.walk + 1) })} aria-label={t('alerts.routine.plus')}>＋</button>
              </div>
            </div>
          </>
        )}
        {step === 3 && sub === 'ask' && (
          <div className="rb-card">
            <div className="rb-ch"><Shuffle size={22} aria-hidden /><span><b>{t('alerts.routine.askQ', { what: which({ ...d, xfer: NO_XFER }) })}</b><small>{t('alerts.routine.askNote')}</small></span></div>
            <div className="rb-chips">
              <button aria-pressed={!x.on} onClick={() => { setX({ on: false }); setSub('dest'); }}>{t('alerts.routine.no')}</button>
              <button aria-pressed={x.on} onClick={() => { setX({ on: true }); setSub('off'); }}>{t('alerts.routine.yes')}</button>
            </div>
          </div>
        )}
        {step === 3 && sub === 'off' && (
          <div className="rb-card">
            <div className="rb-ch"><MapPin size={22} aria-hidden /><span><b>{which({ ...d, xfer: NO_XFER })}</b><small>{x.off ? t('alerts.routine.offAt', { name: stopLabel(x.off.name) }) : t('alerts.routine.offWhere')}</small></span></div>
            {offs === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !offs.length ? <p className="muted">{t('alerts.routine.offFail')}</p> : (
              <>
                {picks.length > 0 && (
                  <>
                    <div className="rb-xsec">{t('alerts.routine.goodXfer')}<small>{t(d.what?.kind === 'bus' ? 'alerts.routine.goodXferBus' : 'alerts.routine.xferStation')}</small></div>
                    <div className="rb-xpicks">
                      {picks.map(o => (
                        <button key={`${o.seq ?? ''}${o.name}`} className="rb-xpick" aria-pressed={isOff(o)} onClick={() => pickOff(o)}>
                          <OffBadges o={o} max={3} /><b>{stopLabel(o.name)}</b><small>{t('alerts.routine.pickInfo', { n: o.n, m: offMinutes(d.what!.kind, o.n) })}</small>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <PlaceList key="off" items={offs} kind={d.what!.kind} label={t('alerts.routine.offSearch')} picked={isOff} onPick={pickOff} />
              </>
            )}
          </div>
        )}
        {step === 3 && sub === 'place' && x.off && (
          <div className="rb-card">
            <div className="rb-ch"><Route size={22} aria-hidden /><span><b>{t('alerts.routine.near', { name: stopLabel(x.off.name) })}</b><small>{t('alerts.routine.nearNote')}</small></span></div>
            {near === null && x.off.lat ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !near?.length && !x.place ? <p className="muted">{t('alerts.routine.nearNone')}</p> : (
              <div className="rb-opts">
                {x.place && !near?.some(isNear) && (
                  <button className="rb-opt" aria-pressed onClick={() => setSub('what')}><span className="grow"><b>{stopLabel(x.place.f.name)}</b></span><i className="rb-radio" /></button>
                )}
                {(near ?? []).map(n => (
                  <button key={`${n.kind}${n.kind === 'bus' ? n.f.id : n.f.name}`} className="rb-opt" onClick={() => pickNear(n)} aria-pressed={isNear(n)}>
                    <span className={`rb-oic ${n.kind}`}>{n.kind === 'bus' ? <Bus size={20} aria-hidden /> : <TrainFront size={20} aria-hidden />}</span>
                    <span className="grow"><b>{stopLabel(n.f.name)}</b><small>{n.kind === 'bus' ? [n.f.toward && t('alerts.toward', { name: stopToward(n.f)! }), n.f.mobile_no?.trim()].filter(Boolean).join(' · ') || t('alerts.stop') : n.f.lines?.map(l => lineName(l, lang)).join(' · ')} · {formatDist(n.dist)}</small></span><i className="rb-radio" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {step === 3 && sub === 'what' && x.place && (
          <div className="rb-card">
            <div className="rb-ch"><Route size={22} aria-hidden /><span><b>{stopLabel(x.place.f.name)}</b><small>{t(x.place.kind === 'bus' ? 'alerts.routine.routesHere' : 'alerts.routine.linesHere')}</small></span></div>
            {xChoices === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !xChoices.length && !x.what ? <p className="muted">{t('alerts.routine.loadFail')}</p> : (
              <div className="rb-chips">
                {x.what && !xChoices.some(sameX) && <button aria-pressed onClick={() => setSub('dest')}>{xWhat}</button>}
                {xChoices.filter(other).map(w => (
                  <button key={w.kind === 'bus' ? `${w.a.routeId}-${w.a.staOrder}` : `${w.lineId}${w.updn}`} aria-pressed={sameX(w)} onClick={() => pickWhat(w)}>
                    {w.kind === 'bus' ? busText(w.a, t) : w.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {step === 3 && sub === 'dest' && end.what && (
          <div className="rb-card">
            <div className="rb-ch"><Flag size={22} aria-hidden /><span><b>{end.label}</b><small>{end.dest ? t('alerts.routine.offAt', { name: stopLabel(end.dest.name) }) : t('alerts.routine.destWhere', { name: end.at })}</small></span></div>
            <button className="rb-xskip" onClick={() => end.pick(null)}>{t('alerts.routine.skip')}</button>
            {end.dest && dests !== null && !dests.some(end.picked) && ( // saved before, not in today's list: still shown as picked
              <div className="rb-xlist"><button className="rb-xrow" aria-pressed onClick={() => end.pick({ ...end.dest!, lng: 0, lat: 0, n: 0, lines: [], routes: null })}>
                <span className="grow"><b>{stopLabel(end.dest.name)}</b></span><i className="rb-radio" /></button></div>
            )}
            {dests === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} /> : !dests.length ? <p className="muted">{t('alerts.routine.destFail')}</p>
              : <PlaceList key="dest" items={dests} kind={end.what.kind} label={t('alerts.routine.offSearch')} picked={end.picked} onPick={end.pick} />}
          </div>
        )}
        {step === 3 && sub === 'walk' && (
          <div className="rb-card">
            <p className="rb-xsum">{rich(t('alerts.routine.sum', { off: stopLabel(x.off?.name ?? ''), place: stopLabel(x.place?.f.name ?? ''), what: xWhat,
              end: x.dest ? t('alerts.routine.sumTo', { name: stopLabel(x.dest.name) }) : t('alerts.routine.sumNoDest') }))}</p>
            <div className="rb-walk">
              <button onClick={() => setX({ walk: Math.max(1, x.walk - 1) })} aria-label={t('alerts.routine.minus')}>−</button>
              <b>{t('alerts.min', { n: x.walk })}</b>
              <button onClick={() => setX({ walk: Math.min(30, x.walk + 1) })} aria-label={t('alerts.routine.plus')}>＋</button>
            </div>
          </div>
        )}
        {error && <p className="error">{error.text}</p>}
        {error?.upgrade && <UpgradeLink />}
      </div>
      <div className="sheet-actions rb-acts">
        {leg === 'back' && step === 0
          ? <button className="btn ghost" disabled={busy} onClick={() => save(false)}>{t('alerts.routine.saveGoOnly')}</button>
          : <button className="btn ghost" onClick={back}>{t(step === 0 ? 'alerts.cancel' : 'alerts.routine.prev')}</button>}
        <button className="btn rb-go" disabled={!ok || busy} onClick={next}>
          {leg === 'back' && leaving ? <><Bell size={18} aria-hidden /> {t(busy ? 'alerts.saving' : 'alerts.routine.done')}</> : t('alerts.routine.next')}
        </button>
      </div>
      </PassGate>
    </Sheet>
  );
}
