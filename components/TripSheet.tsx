'use client';
// 길찾기 on the 지도 tab (2026-11-27, user; 시안 B+D): the ways to a place, soonest first catchable on top, drawn on the tab's one map;
// a way opens to its steps with the live first ride and "탔어요". 서울 관광 명소 near the destination show as markers.
// Spec: docs/superpowers/specs/2026-11-27-map-route-design.md · Plan: docs/superpowers/plans/2026-11-27-map-route.md
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { Bell, ChevronLeft, ChevronRight, Clock, Footprints, Landmark, Maximize2, MoveUpRight, Navigation, Repeat, X } from 'lucide-react';
import { useTrip, type TripState } from '@/lib/use-trip.ts';
import { arrivedAt, guideSteps, transferDoor } from '@/lib/trip-guide.ts';
import { walkHint } from '@/lib/route-hints.ts';
import { canPrefillRoutine } from '@/lib/trip-routine.ts';
import { fetchRoad } from '@/lib/route-line.ts';
import { walkSec, type DirectOption } from '@/lib/direct-route.ts';
import { departBaseMs, estimateFareKrw, filterTripOptions, type TripFilter, type TripOption, type WayTag } from '@/lib/trip-options.ts';
import type { TripLeg } from '@/lib/transit-trips.ts';
import type { TransferNext } from '@/lib/routine-transfer.ts';
import { escArrow, type MapView } from '@/lib/map-view.ts';
import type { ExitEscalator } from '@/lib/escalators.ts';
import { devPos, distM, formatDist, type LatLng } from '@/lib/geo.ts';
import type { NearPlace, Place } from '@/lib/attractions.ts';
import { LINES } from '@/lib/subway.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { clock, type Lang, type Tr } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { signKo } from '@/lib/sign-name.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { loadMe } from '@/lib/alerts-client.ts';
import { useAccessible } from './useAccessible.ts';
import ShowCard, { type ShowCardData } from './ShowCard.tsx';

type Ride = DirectOption | TripLeg;
const TAG_KEY = { fast: 'route.tagFast', walk: 'route.tagWalk' } as const satisfies Record<WayTag, string>;
const mins = (s: number) => Math.max(1, Math.round(s / 60));
const fareText = (o: TripOption, t: Tr) => { const n = estimateFareKrw(o); return n === null ? '' : ` · ${t('route.fare', { n: n.toLocaleString('en-US') })}`; };
export const boardHref = (b: TransferNext) => (b.kind === 'bus'
  ? `/bus?route=${b.routeId}&name=${encodeURIComponent(b.routeName)}&s=${b.stationId}&rg=${b.region}`
  : `/subway?station=${encodeURIComponent(b.name)}`);
export const boardName = (r: Ride, lang: Lang) => (r.board.kind === 'bus' ? stopLabel(r.board.stationName) : stationLabel(r.board.name, lang));
export const offName = (r: Ride, lang: Lang) => (r.board.kind === 'bus' ? stopLabel(r.off.name) : stationLabel(r.off.name, lang));
// the Korean as the sign says it, big beside a translated name (lib/sign-name.ts); null on the Korean screen
const boardKo = (r: Ride, lang: Lang) => signKo(r.board.kind, r.board.kind === 'bus' ? r.board.stationName : r.board.name, boardName(r, lang));
const offKo = (r: Ride, lang: Lang) => signKo(r.board.kind, r.off.name, offName(r, lang));
const placeKo = (p: Place) => (p.ko && p.ko !== p.name ? p.ko : null);
const Ko = ({ ko, big }: { ko: string | null; big?: boolean }) => (ko ? <span className={big ? 'tg-ko' : 'ts-ko'} lang="ko">{ko}</span> : null);
export const firstText = (t: Tr, s: number | null) => (s === null ? t('route.noLive') : s < 60 ? t('route.firstSoon') : t('route.firstIn', { n: mins(s) }));
/** Seconds door to door: live when known, else the estimate. */
export const secsOf = (o: TripOption) => o.total ?? (o.kind === 'direct' ? o.o.walkIn + o.o.ride + o.o.walkOut : o.timing.total);
/** [walk, ride, walk, ride, …, walk] seconds, for the bar and the steps. */
const parts = (o: TripOption): { s: number; ride?: Ride }[] => (o.kind === 'direct'
  ? [{ s: o.o.walkIn }, { s: o.o.ride, ride: o.o }, { s: o.o.walkOut }]
  : [{ s: o.trip.walkIn }, ...o.trip.legs.flatMap(l => [{ s: l.ride, ride: l }, { s: l.walkAfter }])]);

type Props = { from: LatLng; fromName?: string | null; to: Place; view: MapView | null; onPickPlace: (p: Place) => void; onRide: (o: TripOption, i: number) => void; onRoutine?: (o: TripOption) => void; routineBusy?: boolean };

export default function TripSheet({ from, fromName, to, view, onPickPlace, onRide, onRoutine, routineBusy }: Props) {
  const t = useT();
  const lang = useLang();
  useStopNames(); // bus stop names in the screen's language; redraws when the file comes in
  const [sel, setSel] = useState<string | null>(null); // the way opened to its steps
  const [at, setAt] = useState<string | null>(null); // custom departure time 'HH:MM' (null = live now)
  const [modeFilter, setModeFilter] = useState<TripFilter>('all');
  const [accessible] = useAccessible();
  const trip = useTrip(from, to, sel, at);
  const [guide, setGuide] = useState(false); // that way as 단계별 안내
  const [places, setPlaces] = useState<NearPlace[]>([]);
  const [picked, setPicked] = useState<NearPlace | null>(null);
  const [destExits, setDestExits] = useState<ExitEscalator[]>([]);
  const [pickedExit, setPickedExit] = useState<ExitEscalator | null>(null);
  useEffect(() => { setSel(null); setGuide(false); setModeFilter('all'); }, [to.id]);
  const baseMs = departBaseMs(at, Date.now());
  const visible = useMemo(() => filterTripOptions(trip.options, modeFilter, accessible), [trip.options, modeFilter, accessible]);

  const open = trip.options.find(o => o.key === sel) ?? null;
  const shown = open ?? visible[0] ?? trip.options[0] ?? null; // the way on the map: the opened one, else the first
  const offSubway = useMemo(() => {
    const rides = shown?.rides ?? [];
    for (let k = rides.length - 1; k >= 0; k--) if (rides[k].board.kind === 'subway') return rides[k].off.name;
    return null;
  }, [shown?.key]); // eslint-disable-line react-hooks/exhaustive-deps -- rides change only when the shown option key changes
  // On the map: straight lines at once, the bus's road when its shape comes. Redrawn only when the way changes, not every 15 s.
  const drawKey = `${shown?.key ?? ''}|${trip.state}|${from.lng},${from.lat}|${to.id}`;
  useEffect(() => {
    if (!view) return;
    const rides = shown?.rides ?? [];
    let alive = true;
    view.showTrip({ from, to, rides, roads: rides.map(() => null) });
    if (rides.some(r => !('color' in r && r.color))) Promise.all(rides.map(fetchRoad)).then(roads => { if (alive) view.showTrip({ from, to, rides, roads }); });
    return () => { alive = false; };
  }, [view, drawKey]); // eslint-disable-line react-hooks/exhaustive-deps -- drawKey names everything the drawing depends on

  // 서울 관광 명소 within 1 km of the destination: one request per destination (CDN a day).
  useEffect(() => {
    setPlaces([]); setPicked(null);
    const c = new AbortController();
    fetch(`/api/places/near?at=${to.lng},${to.lat}&lang=${lang}`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null)).then(d => d && setPlaces(d.places ?? []), () => {});
    return () => c.abort();
  }, [to.lng, to.lat, lang]);
  // Escalator exits around the trip's destination subway station (static JSON, zero DB).
  useEffect(() => {
    setDestExits([]); setPickedExit(null);
    if (!offSubway) return;
    const c = new AbortController();
    fetch(`/api/subway/escalators?name=${encodeURIComponent(offSubway)}`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null)).then(d => d && setDestExits(d.exits ?? []), () => {});
    return () => c.abort();
  }, [offSubway]);
  const geoExits = useMemo(() => destExits.filter((e): e is ExitEscalator & { lat: number; lng: number } => e.lat != null && e.lng != null), [destExits]);
  useEffect(() => { view?.showPlaces(places, p => { setPickedExit(null); setPicked(p); }, picked?.code ?? null); }, [view, places, picked]);
  useEffect(() => { view?.showExits(destExits, e => { setPicked(null); setPickedExit(e); }, pickedExit?.no ?? null); }, [view, destExits, pickedExit]);
  useEffect(() => () => { view?.showTrip(null); view?.showPlaces([], () => {}); view?.showExits([], () => {}); }, [view]); // leaving 길찾기: take it all off

  return (
    <section className={view ? 'ts' : 'ts full'} aria-label={t('route.title')}>
      {view && (places.length > 0 || geoExits.length > 0) && ( // the list engine has no map to show them on
        <div className="ts-chips">
          {geoExits.length > 0 && (
            <button className="ts-chip esc" onClick={() => view?.frame([to, ...geoExits])}>
              <MoveUpRight size={15} aria-hidden /> {t('subway.esc.tripChip', { n: geoExits.length })}
            </button>
          )}
          {places.length > 0 && (
            <button className="ts-chip" onClick={() => view?.frame([to, ...places])}>
              <Landmark size={15} aria-hidden /> {t('route.near', { n: places.length })}
            </button>
          )}
        </div>
      )}
      {pickedExit && (
        <div className="ts-place card">
          <button className="ts-x" onClick={() => setPickedExit(null)} aria-label={t('common.close')}><X size={16} aria-hidden /></button>
          <b>{t('subway.esc.exitFull', { n: pickedExit.no })} · {lineName(pickedExit.line, lang)}</b>
          <span className={pickedExit.dir !== 'both' ? 'esc-warn' : 'muted'}>
            {t(pickedExit.dir === 'both' ? 'subway.esc.both' : pickedExit.dir === 'up' ? 'subway.esc.upOnly' : 'subway.esc.downOnly')}
          </span>
          {pickedExit.lat != null && pickedExit.lng != null && (
            <span className="muted">{t('route.walkFrom', { name: to.name, n: mins(walkSec(distM({ lat: pickedExit.lat, lng: pickedExit.lng }, to))) })}</span>
          )}
          {pickedExit.dir === 'up' && <span className="ts-hours">{t('subway.esc.upTip')}</span>}
          {pickedExit.dir === 'down' && <span className="ts-hours">{t('subway.esc.downTip')}</span>}
        </div>
      )}
      {picked && !pickedExit && (
        <div className="ts-place card">
          <button className="ts-x" onClick={() => setPicked(null)} aria-label={t('common.close')}><X size={16} aria-hidden /></button>
          <b>{picked.name}</b>
          <span className="muted">{t('route.walkFrom', { name: to.name, n: mins(walkSec(picked.dist)) })}</span>
          {picked.useTime && <span className="ts-hours">{picked.useTime}</span>}
          {picked.closed && <span className="ts-hours">{t('route.closedOn', { d: picked.closed })}</span>}
          <button className="link-btn ts-go" onClick={() => onPickPlace({ id: `att:${picked.code}`, name: picked.name, addr: '', cat: t('route.attraction'),
            lng: picked.lng, lat: picked.lat, dist: null })}>{t('route.goHere')} <ChevronRight size={14} aria-hidden /></button>
        </div>
      )}
      <div className="ts-body">
        {open && guide ? <Guide o={open} to={to} from={from} view={view} secsAt={trip.secsAt} destExits={destExits} onRide={i => onRide(open, i)} onClose={() => setGuide(false)} />
          : open ? <Steps o={open} fromName={fromName} to={to} baseMs={baseMs} at={at} destExits={destExits} onFocusExits={view && geoExits.length ? () => view.frame([to, ...geoExits]) : undefined} onBack={() => setSel(null)} onRide={() => onRide(open, 0)} onGuide={() => setGuide(true)}
            onRoutine={onRoutine && canPrefillRoutine(open) ? () => onRoutine(open) : undefined} routineBusy={routineBusy} />
          : trip.state !== 'done' ? <p className="muted rp-msg" role="status">{t('route.finding')}</p>
          : <>
            <div className="ts-head">
              <h2>{t('route.ways', { n: visible.length + (modeFilter === 'all' && trip.walk !== null ? 1 : 0) })}</h2>
              <span className="muted">{!at && <i className="live-dot" />}{t(at ? 'route.byTime' : 'route.byFirst')}</span>
            </div>
            <div className="ts-when" role="group" aria-label={t('route.departAt')}>
              <button type="button" className="ts-when-btn" aria-pressed={!at} onClick={() => setAt(null)}>{t('route.departNow')}</button>
              <label className={`ts-when-btn ts-when-at${at ? ' on' : ''}`}>
                <Clock size={14} aria-hidden />
                <span>{at ? t('route.departClock', { time: at }) : t('route.departAt')}</span>
                <input type="time" value={at ?? '08:00'} onChange={e => setAt(e.target.value || null)} aria-label={t('route.departAt')} />
              </label>
            </div>
            {trip.options.length > 0 && (
              <div className="ts-when" role="group" aria-label={t('bus.map.show')}>
                {([['all', 'route.filterAll'], ['subway', 'route.filterSubway'], ['bus', 'route.filterBus']] as const).map(([f, key]) => (
                  <button key={f} type="button" className="ts-when-btn" aria-pressed={modeFilter === f} onClick={() => setModeFilter(f)}>{t(key)}</button>
                ))}
              </div>
            )}
            {modeFilter === 'all' && trip.walk !== null && <div className="card ts-card ts-walk"><Footprints size={16} aria-hidden /><b>{t('route.walkAll', { n: mins(trip.walk) })}</b></div>}
            {visible.map((o, i) => (
              <button key={o.key} className={`card ts-card${i === 0 ? ' top' : ''}`} onClick={() => setSel(o.key)}>
                <span className="ts-first">
                  <span className="muted">{t(at ? 'route.departAt' : 'route.firstLabel')}</span>
                  <b>{at ?? firstText(t, o.first)}</b>
                </span>
                <span className="ts-mid">
                  {o.tags.length > 0 && <span className="ts-tags">{o.tags.map(g => <i key={g} className={g}>{t(TAG_KEY[g])}</i>)}</span>}
                  <Chips rides={o.rides} />
                  <span className="muted">{o.kind === 'direct'
                    ? t('route.ride', { from: boardName(o.o, lang), to: offName(o.o, lang), n: o.o.stops })
                    : `${t('route.xfer', { n: o.trip.legs.length - 1 })} · ${t('route.walk', { n: mins(parts(o).filter(p => !p.ride).reduce((s, p) => s + p.s, 0)) })}`}
                    {fareText(o, t)}</span>
                </span>
                <span className="ts-end"><b className={o.total === null || o.estimated ? 'muted' : undefined}>{t('route.total', { n: mins(secsOf(o)) })}</b>
                  <span className="muted">{t('route.arrive', { time: clock(lang, baseMs + secsOf(o) * 1000) })}</span></span>
                <Bar o={o} />
              </button>
            ))}
            {!visible.length && trip.options.length > 0 && <p className="muted rp-msg">{t('route.filterEmpty')}</p>}
            {!trip.options.length && trip.walk === null && <p className="muted rp-msg" role={trip.err ? 'alert' : undefined}>{trip.err ?? t('route.none')}</p>}
            {trip.options.length > 0 && <p className="muted rp-note">{t('route.note')}{trip.estimated && <><br />{t('route.estimated')}</>}</p>}
          </>}
      </div>
    </section>
  );
}

/** Route chips per ride: bus numbers (two at most), a subway line in its colour. */
export function Chips({ rides }: { rides: Ride[] }) {
  const t = useT();
  const lang = useLang();
  return (
    <span className="rp-routes">{rides.map((r, i) => (
      <Fragment key={i}>
        {i > 0 && <span className="rp-sep" aria-hidden>›</span>}
        {r.board.kind === 'bus'
          ? <>{(r.routes ?? []).slice(0, 2).map(x => <i key={x.routeId}>{x.routeName}</i>)}
            {(r.routes?.length ?? 0) > 2 && <span className="muted">{t('route.more', { n: r.routes!.length - 2 })}</span>}</>
          : <i className="rp-line" style={{ background: r.color }}>{lineName(LINES[r.board.lineId]?.name ?? '', lang)}</i>}
      </Fragment>
    ))}</span>
  );
}

/** Walking grey, rides in their colour, each as long as it takes. */
export function Bar({ o }: { o: TripOption }) {
  return (
    <span className="ts-bar" aria-hidden>{parts(o).filter(p => p.s > 0).map((p, i) => (
      <i key={i} style={{ flexGrow: p.s, background: p.ride ? p.ride.color ?? 'var(--c-bus)' : 'var(--dot)' }} />
    ))}</span>
  );
}

const exitSummary = (list: ExitEscalator[], t: Tr) => list.map(e => `${t('subway.esc.exitShort', { n: e.no })}${e.dir === 'both' ? '' : `(${escArrow(e.dir)})`}`).join(' · ');

/** 시안 D: one way's steps, top to bottom, and 탔어요 for its first ride. */
function Steps({ o, fromName, to, baseMs, at, destExits, onFocusExits, onBack, onRide, onGuide, onRoutine, routineBusy }: { o: TripOption; fromName?: string | null; to: Place; baseMs: number; at: string | null; destExits: ExitEscalator[]; onFocusExits?: () => void; onBack: () => void; onRide: () => void; onGuide: () => void; onRoutine?: () => void; routineBusy?: boolean }) {
  const t = useT();
  const lang = useLang();
  const ps = parts(o), sec = secsOf(o), first = o.rides[0];
  let lastSubIdx = -1;
  for (let k = o.rides.length - 1; k >= 0; k--) if (o.rides[k].board.kind === 'subway') { lastSubIdx = k; break; }
  return (
    <>
      <button className="link-btn ts-back" onClick={onBack}><ChevronLeft size={16} aria-hidden /> {t('route.back')}</button>
      <div className="ts-sum">
        <b>{t('route.total', { n: mins(sec) })}</b>
        <span>{at ? `${t('route.departClock', { time: at })} · ` : ''}{t('route.arrive', { time: clock(lang, baseMs + sec * 1000) })}{fareText(o, t)}</span>
      </div>
      <ol className="ts-steps">
        {(() => {
          const h0 = walkHint(o.rides, 0, to.id.startsWith('sub:'));
          return (
            <li className="walk">
              <b>{fromName || t('route.myPlace')}</b>
              <span className="muted">{t('route.walk', { n: mins(ps[0].s) })}</span>
              {h0.enterExit && <span className="ts-xfer-hint">{t('route.enterExit', { no: h0.enterExit })}</span>}
            </li>
          );
        })()}
        {o.rides.map((r, i) => {
          const h = walkHint(o.rides, i + 1 < o.rides.length ? i + 1 : null, to.id.startsWith('sub:'));
          const exits = [
            h.leaveExit && t('route.leaveExit', { no: h.leaveExit }),
            h.enterExit && t('route.enterExit', { no: h.enterExit }),
          ].filter(Boolean).join(' · ');
          const walkLabel = h.xfer
            ? `${t('route.xferTo', { line: lineName(LINES[h.xfer.toLineId]?.name ?? '', lang) })} · ${t('route.walk', { n: mins(ps[2 * i + 2].s) })}`
            : t('route.walk', { n: mins(ps[2 * i + 2].s) });
          return (
            <Fragment key={i}>
              <li className="ride" style={{ '--c': r.color ?? 'var(--c-bus)' } as CSSProperties}>
                <b>{t('route.getOn', { name: boardName(r, lang) })}</b><Ko ko={boardKo(r, lang)} />
                <span className="ts-live">
                  <Chips rides={[r]} />
                  {r.board.kind === 'subway' && r.board.heading && <span className="muted">{t('alerts.toward', { name: stationName(r.board.heading, lang) })}</span>}
                  {i === 0 && !at && <b className="eta">{firstText(t, o.first)}</b>}
                </span>
                <span className="muted">{t('route.stopsMin', { n: r.stops, m: mins(r.ride) })}</span>
              </li>
              <li className="off" style={{ '--c': r.color ?? 'var(--c-bus)' } as CSSProperties}>
                <b>{t('route.getOff', { name: offName(r, lang) })}</b><Ko ko={offKo(r, lang)} />
                <span className="muted">{walkLabel}</span>
                {h.xfer?.door && <span className="ts-xfer-hint">{t('route.fastXfer', h.xfer.door)}</span>}
                {exits && <span className="ts-xfer-hint">{exits}</span>}
                {i === lastSubIdx && destExits.length > 0 && (
                  onFocusExits ? (
                    <button type="button" className="link-btn ts-esc-hint" onClick={onFocusExits}>
                      {t('subway.esc.tripHint', { list: exitSummary(destExits, t) })}
                    </button>
                  ) : (
                    <span className="ts-esc-hint">{t('subway.esc.tripHint', { list: exitSummary(destExits, t) })}</span>
                  )
                )}
              </li>
            </Fragment>
          );
        })}
        <li className="end"><b>{to.name}</b><Ko ko={placeKo(to)} /><span className="muted">{t('route.arrive', { time: clock(lang, baseMs + sec * 1000) })}</span></li>
      </ol>
      <div className="ts-acts">
        <button className="btn" onClick={onGuide}><Navigation size={18} aria-hidden /> {t('route.guideStart')}</button>
        <button className="btn ghost" onClick={onRide}><Bell size={18} aria-hidden /> {t('route.rideAlert')}</button>
        {onRoutine && <button className="btn ghost" disabled={routineBusy} onClick={onRoutine}><Repeat size={18} aria-hidden /> {t('route.makeRoutine')}</button>}
        <Link className="rp-live" href={boardHref(first.board)}>{t('route.live', { name: boardName(first, lang) })}<ChevronRight size={16} aria-hidden /></Link>
      </div>
    </>
  );
}

/** 단계별 안내 (2026-11-29, user: 처음 쓰는 외국인도 내비게이션처럼): the one thing to do now, big; GPS moves it on (lib/trip-guide.ts),
 *  the buttons always do. No new calls but one /api/subway/fast at a subway→subway change (the door nearest the change). */
function Guide({ o, to, from, view, secsAt, destExits, onRide, onClose }: { o: TripOption; to: Place; from: LatLng; view: MapView | null;
  secsAt: TripState['secsAt']; destExits: ExitEscalator[]; onRide: (i: number) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const steps = useMemo(() => guideSteps(o, to), [o.key, to.id]); // eslint-disable-line react-hooks/exhaustive-deps -- o is re-ranked every 15 s, its way isn't
  const [i, setI] = useState(0);
  const [pos, setPos] = useState<{ lng: number; lat: number; accuracy: number } | null>(null);
  const [noGps, setNoGps] = useState(false);
  const [door, setDoor] = useState<{ car: number; door: number } | null>(null);
  const [paid, setPaid] = useState<boolean | null>(null); // null: signed out (탔어요 asks to sign in first)
  const [card, setCard] = useState<ShowCardData | null>(null);
  const step = steps[Math.min(i, steps.length - 1)];

  const viewRef = useRef(view);
  viewRef.current = view;

  // Only while the guide is open. One step per fix at most: a fix inside two circles moves one step, the next fix the next.
  useEffect(() => {
    const dev = devPos();
    if (dev) {
      const q = { ...dev, accuracy: 10 };
      setPos(q); setNoGps(false);
      viewRef.current?.setMe(q);
      return;
    }
    if (!navigator.geolocation) { setNoGps(true); return; }
    const id = navigator.geolocation.watchPosition(p => {
      const q = { lng: p.coords.longitude, lat: p.coords.latitude, accuracy: p.coords.accuracy };
      setPos(q); setNoGps(false);
      viewRef.current?.setMe(q);
      setI(k => (k < steps.length - 1 && arrivedAt(steps[k], q) ? k + 1 : k));
    }, () => setNoGps(true), { enableHighAccuracy: true, maximumAge: 5000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [steps]);

  // Keep the screen awake while walking/riding in step-by-step guidance (re-acquired when returning to the tab).
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl) return;
    let lock: { release(): Promise<void> } | null = null, alive = true;
    const acquire = () => {
      if (!alive || document.visibilityState !== 'visible') return;
      wl.request('screen').then(l => { if (alive) lock = l; else l.release().catch(() => {}); }, () => {});
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => { alive = false; document.removeEventListener('visibilitychange', acquire); lock?.release().catch(() => {}); };
  }, []);

  useEffect(() => { loadMe().then(m => setPaid(m ? m.plan === 'paid' : null), () => {}); }, []);

  // Where a walk starts when there's no fix: home, or where the ride before it gets off.
  const before = (k: number | null) => (k === null ? o.rides[o.rides.length - 1].off : k === 0 ? from : o.rides[k - 1].off);
  useEffect(() => {
    if (!view) return;
    const pt = ([lng, lat]: [number, number]) => ({ lng, lat });
    view.frame(step.kind === 'ride' ? o.rides[step.ride].path.map(pt)
      : step.kind === 'board' ? [pt(o.rides[step.ride].path[0]), o.rides[step.ride].off]
      : [pos ?? before(step.kind === 'walk' ? step.next : null), step.to]);
  }, [view, i]); // eslint-disable-line react-hooks/exhaustive-deps -- reframed when the step changes, not on every fix

  // Subway → subway: the car and door nearest the change (preloaded from /api/route/transfer, falling back to /api/subway/fast).
  const prev = step.kind === 'board' && step.ride > 0 ? o.rides[step.ride - 1] : null, cur = step.kind === 'board' ? o.rides[step.ride] : null;
  const preDoor = prev && 'xferDoor' in prev ? prev.xferDoor ?? null : null;
  const change = prev?.board.kind === 'subway' && cur?.board.kind === 'subway' ? { prev: prev.board, cur: cur.board } : null;
  useEffect(() => {
    if (preDoor) { setDoor(preDoor); return; }
    setDoor(null);
    if (!change) return;
    const c = new AbortController();
    fetch(`/api/subway/fast?name=${encodeURIComponent(change.cur.name)}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null))
      .then(d => d && setDoor(transferDoor(d.transfers ?? [], LINES[change.prev.lineId]?.name ?? '', LINES[change.cur.lineId]?.name ?? '', change.cur.heading, change.prev.updn)), () => {});
    return () => c.abort();
  }, [preDoor, change?.cur.name, change?.prev.lineId, change?.prev.updn]); // eslint-disable-line react-hooks/exhaustive-deps -- the change names it

  const eta = (r: Ride) => <b className="eta">{firstText(t, secsAt(r)?.find(s => s >= 0) ?? null)}</b>;
  const koBoard = (r: Ride) => (r.board.kind === 'subway' ? stationLabel(r.board.name, 'ko') : r.board.stationName);
  const stepCard: ShowCardData = step.kind === 'walk'
    ? (step.next === null
      ? { ko: to.ko || to.name, sub: to.ko && to.ko !== to.name ? to.name : to.addr || null, prompt: t('route.showGo') }
      : { ko: koBoard(o.rides[step.next]), sub: boardName(o.rides[step.next], lang), prompt: t('route.showGo') })
    : step.kind === 'board'
      ? { ko: koBoard(o.rides[step.ride]), sub: boardName(o.rides[step.ride], lang), prompt: t('route.showGo') }
      : step.kind === 'ride'
        ? { ko: o.rides[step.ride].board.kind === 'subway' ? stationLabel(o.rides[step.ride].off.name, 'ko') : o.rides[step.ride].off.name,
            sub: offName(o.rides[step.ride], lang), prompt: t('route.showOff') }
        : { ko: to.ko || to.name, sub: to.ko && to.ko !== to.name ? to.name : to.addr || null, prompt: t('route.showGo') };
  return (
    <div className="tg">
      <div className="tg-bar">
        <button className="link-btn ts-back" onClick={onClose}><X size={16} aria-hidden /> {t('route.guideEnd')}</button>
        <button type="button" className="link-btn tg-show" onClick={() => setCard(stepCard)}><Maximize2 size={15} aria-hidden /> {t('route.showCard')}</button>
      </div>
      <span className="tg-count">{i + 1}/{steps.length}</span>
      {step.kind === 'walk' && (() => {
        // the walk itself, stop (or home) to target, as the way planned it — not from wherever the phone is (11-29: 16 km when stepped ahead)
        const next = step.next === null ? null : o.rides[step.next], d = distM(before(step.next), step.to);
        const h = walkHint(o.rides, step.next, to.id.startsWith('sub:'));
        const exits = [
          h.leaveExit && t('route.leaveExit', { no: h.leaveExit }),
          h.enterExit && t('route.enterExit', { no: h.enterExit }),
        ].filter(Boolean).join(' · ');
        return <>
          <b className="tg-main"><Footprints size={22} aria-hidden /> {t('route.guideWalkTo', { name: next ? boardName(next, lang) : to.name })}</b>
          <Ko big ko={next ? boardKo(next, lang) : placeKo(to)} />
          <span className="tg-sub">{t('route.guideLeft', { dist: formatDist(d), n: mins(step.sec) })}</span>
          {exits && <span className="tg-door">{exits}</span>}
          {h.xfer?.door && <span className="tg-door">{t('route.guideDoor', h.xfer.door)}</span>}
          {!next && o.rides[o.rides.length - 1]?.board.kind === 'subway' && destExits.length > 0 && (
            <span className="tg-door">{t('subway.esc.tripHint', { list: exitSummary(destExits, t) })}</span>
          )}
          {next && <span className="tg-next"><span className="muted">{t('route.guideNext')}</span><Chips rides={[next]} />{eta(next)}</span>}
        </>;
      })()}
      {step.kind === 'board' && (() => {
        const r = o.rides[step.ride];
        return <>
          <b className="tg-main">{t('route.getOn', { name: boardName(r, lang) })}</b>
          <Ko big ko={boardKo(r, lang)} />
          <span className="tg-next"><Chips rides={[r]} />
            {r.board.kind === 'subway' && <span>{t('alerts.toward', { name: stationName(r.board.heading, lang) })}</span>}{eta(r)}</span>
          {door && <span className="tg-door">{t('route.guideDoor', door)}</span>}
          <button className="btn" onClick={() => onRide(step.ride)}><Bell size={18} aria-hidden /> {t('route.rideAlert')}</button>
          {paid === false && step.ride < o.rides.length - 1 && <p className="muted tg-gps">{t('route.guidePaid')}</p>}
        </>;
      })()}
      {step.kind === 'ride' && <>
        <b className="tg-main">{t('route.getOff', { name: offName(o.rides[step.ride], lang) })}</b>
        <Ko big ko={offKo(o.rides[step.ride], lang)} />
        <span className="tg-sub">{t('route.stopsMin', { n: o.rides[step.ride].stops, m: mins(o.rides[step.ride].ride) })}</span>
        <button className="btn" onClick={() => onRide(step.ride)}><Bell size={18} aria-hidden /> {t('route.rideAlert')}</button>
        {paid === false && step.ride < o.rides.length - 1 && <p className="muted tg-gps">{t('route.guidePaid')}</p>}
      </>}
      {step.kind === 'end' && <>
        <b className="tg-main">{t('route.guideArrived', { name: to.name })}</b>
        <Ko big ko={placeKo(to)} />
        <button className="btn" onClick={onClose}>{t('route.guideEnd')}</button>
      </>}
      {noGps && <p className="muted tg-gps">{t('route.guideNoGps')}</p>}
      <div className="tg-nav">
        {i > 0 && <button className="btn ghost" onClick={() => setI(i - 1)}><ChevronLeft size={18} aria-hidden /> {t('route.guidePrev')}</button>}
        {i < steps.length - 1 && <button className="btn ghost" onClick={() => setI(i + 1)}>{t('route.guideNextBtn')} <ChevronRight size={18} aria-hidden /></button>}
      </div>
      {card && <ShowCard {...card} onClose={() => setCard(null)} />}
    </div>
  );
}
