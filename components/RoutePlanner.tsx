'use client';
// 길찾기 (2026-11-27, user): from my location to a place searched with Kakao. Step 1: buses and subway lines that go straight there
// (/api/route/direct); step 2: ways with one or two changes (/api/route/transfer). Every ride's stop reads its live arrivals, so
// each card says when the first one I can catch comes and when I'd get there. A card opens to the way on a map (RouteMap).
// Plan: docs/superpowers/plans/2026-11-27-transfer-routing.md
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Bus, ChevronRight, Footprints, MapPin, TrainFront, X } from 'lucide-react';
import RouteMap from './RouteMap.tsx';
import { useGeo } from '@/lib/use-geo.ts';
import { useNow } from '@/lib/use-now.ts';
import { pollVisible } from '@/lib/poll.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { snapNear, type LatLng } from '@/lib/geo.ts';
import { nextUrl, type TransferNext } from '@/lib/routine-transfer.ts';
import { catchSec, optionSecs, sortKey, totalSec, type DirectOption, type Path } from '@/lib/direct-route.ts';
import { tripTiming, type TripTiming } from '@/lib/transit-route.ts';
import type { Trip, TripLeg } from '@/lib/transit-trips.ts';
import { LINES } from '@/lib/subway.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import type { Tr } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Place } from '@/lib/attractions.ts';

type Result = { options: DirectOption[]; walk: number | null };
type Live = Record<string, { data: Parameters<typeof optionSecs>[1]; at: number }>; // by arrivals URL
const POLL_MS = 30_000, MAX_ROUTE_CHIPS = 3, MAX_LEG_CHIPS = 2;
const mins = (s: number) => Math.max(1, Math.round(s / 60));
const ll = (p: LatLng) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;
const boardHref = (b: TransferNext) => (b.kind === 'bus'
  ? `/bus?route=${b.routeId}&name=${encodeURIComponent(b.routeName)}&s=${b.stationId}&rg=${b.region}`
  : `/subway?station=${encodeURIComponent(b.name)}`);
const firstText = (t: Tr, caught: number | null) =>
  caught === null ? t('route.noLive') : caught < 60 ? t('route.firstSoon') : t('route.first', { n: mins(caught) });

export default function RoutePlanner() {
  const t = useT();
  const lang = useLang();
  const geo = useGeo();
  const now = useNow(15_000);
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [live, setLive] = useState<Live>({});
  const [open, setOpen] = useState<string | null>(null); // the card showing its map
  const from = geo.pos ? snapNear(geo.pos) : null; // ~100 m: one CDN copy for the people around

  // Destination search, 300 ms after typing stops.
  useEffect(() => {
    const s = q.trim();
    if (!s || to) { setPlaces(null); return; }
    const c = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/places?q=${encodeURIComponent(s)}&lang=${lang}${geo.pos ? `&near=${ll(geo.pos)}` : ''}`, { signal: c.signal })
        .then(r => r.json()).then(d => setPlaces(d.places ?? []), () => {});
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [q, to, geo.pos, lang]);

  // Straight and with changes side by side: one failing still shows the other.
  const fromKey = from ? ll(from) : null;
  useEffect(() => {
    if (!fromKey || !to) return;
    const c = new AbortController();
    setRes(null); setTrips([]); setErr(null); setLive({}); setOpen(null);
    const get = (path: string) => fetch(`${path}?from=${fromKey}&to=${ll(to)}`, { signal: c.signal })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.message ?? t('err.routeFail')); return d; });
    get('/api/route/direct').then(setRes, (e: Error) => { if (!c.signal.aborted) { setRes({ options: [], walk: null }); setErr(e.message); } });
    get('/api/route/transfer').then(d => setTrips(d.trips ?? []), () => {});
    return () => c.abort();
  }, [fromKey, to, t]);

  // Live arrivals: one request per boarding stop (cards and legs share them), every 30 s while visible.
  const urls = useMemo(() => [...new Set([...(res?.options ?? []).map(o => o.board), ...trips.flatMap(x => x.legs.map(l => l.board))]
    .map(b => nextUrl('', b)))], [res, trips]);
  useEffect(() => {
    if (!urls.length) return;
    return pollVisible(async () => {
      const got = await Promise.all(urls.map(u => fetch(u).then(r => (r.ok ? r.json() : null), () => null)));
      const at = Date.now();
      setLive(Object.fromEntries(urls.flatMap((u, i) => (got[i] ? [[u, { data: got[i], at: dataTime(at, got[i].age) }]] : []))));
      return POLL_MS;
    });
  }, [urls]);

  const cards = useMemo(() => {
    // Bus seconds were true when fetched: count them down. Subway trains carry their own times (secondsLeft inside).
    const secsOf = (x: Pick<DirectOption, 'board' | 'routes'>) => {
      const l = live[nextUrl('', x.board)];
      return l ? optionSecs(x, l.data, now).map(s => (x.board.kind === 'bus' ? secLeft(s, l.at, now) : s)) : null;
    };
    const shell = (key: string, rides: Ride[]) => ({ rides, open: open === key, onToggle: () => setOpen(k => (k === key ? null : key)),
      from: geo.pos ?? from!, to: to! });
    const direct = (res?.options ?? []).map(o => {
      const caught = catchSec(secsOf(o) ?? [], o.walkIn);
      return { key: sortKey(o, caught), el: <OptionCard key={o.key} {...shell(o.key, [o])} o={o} caught={caught} total={totalSec(o, caught)} /> };
    });
    const changes = trips.map(x => {
      const timing = tripTiming(x.walkIn, x.legs, x.legs.map(secsOf));
      return { key: timing.total, el: <TripCard key={x.key} {...shell(x.key, x.legs)} trip={x} timing={timing} /> };
    });
    return [...direct, ...changes].sort((a, b) => a.key - b.key).map(c => c.el);
  }, [res, trips, live, now, open, geo.pos, from, to]);

  const pick = (p: Place) => { setTo(p); setQ(p.name); setPlaces(null); };
  const clear = () => { setTo(null); setQ(''); setRes(null); setTrips([]); setErr(null); setOpen(null); };

  return (
    <div className="page rp">
      <h1>{t('route.title')}</h1>
      <div className="card rp-ends">
        <div className="rp-from">
          <MapPin size={16} aria-hidden />
          {geo.pos ? <span>{t('route.from')}</span>
            : geo.state === 'prompt' ? <button className="link-btn" onClick={geo.ask}>{t('route.fromAsk')}</button>
            : geo.state === 'denied' || geo.state === 'unsupported' ? <span className="muted">{t('route.fromOff')}</span>
            : <span className="muted">{t('route.fromWait')}</span>}
        </div>
        <div className="rp-to">
          <input className="rb-xsearch" value={q} placeholder={t('route.toPh')} aria-label={t('route.toPh')} readOnly={!!to}
            onChange={e => setQ(e.target.value)} enterKeyHint="search" />
          {to && <button className="rp-clear" onClick={clear} aria-label={t('route.change')}><X size={18} aria-hidden /></button>}
        </div>
        {to && <p className="muted rp-addr">{to.addr}</p>}
      </div>

      {!to && q.trim() && (
        places === null ? <p className="muted rp-msg">{t('route.searching')}</p>
          : !places.length ? <p className="muted rp-msg">{t('route.noPlace')}</p>
          : <ul className="card rp-places">{places.map(p => (
            <li key={p.id}><button onClick={() => pick(p)}>
              <b>{p.name}</b>{p.cat && <span className="muted"> · {p.cat}</span>}<br /><span className="muted">{p.addr}</span>
            </button></li>))}</ul>
      )}

      {to && from && (!res ? <p className="muted rp-msg" role="status">{t('route.finding')}</p>
        : <>
          {res.walk !== null && <div className="card rp-opt"><div className="rp-head"><Footprints size={16} aria-hidden /><b>{t('route.walkAll', { n: mins(res.walk) })}</b></div></div>}
          {cards}
          {!cards.length && res.walk === null && <p className="muted rp-msg" role={err ? 'alert' : undefined}>{err ?? t('route.none')}</p>}
          {cards.length > 0 && <p className="muted rp-note">{t('route.note')}{trips.length > 0 && <><br />{t('route.estimated')}</>}</p>}
        </>)}
    </div>
  );
}

type Ride = { board: TransferNext; path: Path; color?: string; routes?: { routeId: string; routeName: string }[] };
type Shell = { rides: Ride[]; open: boolean; onToggle: () => void; from: LatLng; to: LatLng };

/** A card that opens to its way on the map, with a link to each ride's live arrivals. */
function RouteCard({ rides, open, onToggle, from, to, children }: Shell & { children: ReactNode }) {
  const t = useT();
  const lang = useLang();
  return (
    <div className="card rp-opt">
      <button className="rp-card" aria-expanded={open} onClick={onToggle}>{children}</button>
      {open && <>
        <RouteMap from={from} to={to} rides={rides} />
        {rides.map((r, i) => (
          <Link key={i} className="rp-live" href={boardHref(r.board)}>
            {r.board.kind === 'bus' ? <Bus size={16} aria-hidden /> : <TrainFront size={16} aria-hidden />}
            {t('route.live', { name: r.board.kind === 'bus' ? r.board.stationName : stationLabel(r.board.name, lang) })}
            <ChevronRight size={16} aria-hidden />
          </Link>
        ))}
      </>}
    </div>
  );
}

function OptionCard({ o, caught, total, ...shell }: Shell & { o: DirectOption; caught: number | null; total: number | null }) {
  const t = useT();
  const lang = useLang();
  const b = o.board;
  const name = (n: string) => (b.kind === 'subway' ? stationLabel(n, lang) : n);
  const routes = o.routes ?? [];
  return (
    <RouteCard {...shell}>
      <div className="rp-head">
        {b.kind === 'bus' ? <>
          <Bus size={16} aria-hidden />
          <span className="rp-routes">{routes.slice(0, MAX_ROUTE_CHIPS).map(r => <i key={r.routeId}>{r.routeName}</i>)}</span>
          {routes.length > MAX_ROUTE_CHIPS && <span className="muted">{t('route.more', { n: routes.length - MAX_ROUTE_CHIPS })}</span>}
        </> : <>
          <TrainFront size={16} aria-hidden />
          <i className="rp-line" style={{ background: o.color }}>{lineName(LINES[b.lineId]?.name ?? '', lang)}</i>
          <span className="muted">{t('alerts.toward', { name: stationName(b.heading, lang) })}</span>
        </>}
        <b className={total === null ? 'rp-total muted' : 'rp-total'}>{t('route.total', { n: mins(total ?? o.walkIn + o.ride + o.walkOut) })}</b>
      </div>
      <p className="rp-ride">{t('route.ride', { from: name(b.kind === 'bus' ? b.stationName : b.name), to: name(o.off.name), n: o.stops })}</p>
      <p className="muted">{t('route.walk', { n: mins(o.walkIn + o.walkOut) })} · {firstText(t, caught)}</p>
    </RouteCard>
  );
}

/** A way with changes: a chip per ride, a line per ride, then changes · walking · the first ride's live arrival. */
function TripCard({ trip, timing, ...shell }: Shell & { trip: Trip; timing: TripTiming }) {
  const t = useT();
  const lang = useLang();
  const walk = trip.walkIn + trip.legs.reduce((s, l) => s + l.walkAfter, 0);
  const name = (l: TripLeg, n: string) => (l.board.kind === 'subway' ? stationLabel(n, lang) : n);
  return (
    <RouteCard {...shell}>
      <div className="rp-head">
        {trip.legs.map((l, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="rp-sep" aria-hidden>›</span>}
            {l.board.kind === 'bus' ? <>
              <Bus size={16} aria-hidden />
              <span className="rp-routes">{(l.routes ?? []).slice(0, MAX_LEG_CHIPS).map(r => <i key={r.routeId}>{r.routeName}</i>)}</span>
              {(l.routes?.length ?? 0) > MAX_LEG_CHIPS && <span className="muted">{t('route.more', { n: l.routes!.length - MAX_LEG_CHIPS })}</span>}
            </> : <>
              <TrainFront size={16} aria-hidden />
              <i className="rp-line" style={{ background: l.color }}>{lineName(LINES[l.board.lineId]?.name ?? '', lang)}</i>
            </>}
          </Fragment>
        ))}
        <b className={timing.estimated ? 'rp-total muted' : 'rp-total'}>{t('route.total', { n: mins(timing.total) })}</b>
      </div>
      {trip.legs.map((l, i) => (
        <p key={i} className="rp-ride">{t('route.ride', { from: name(l, l.board.kind === 'bus' ? l.board.stationName : l.board.name), to: name(l, l.off.name), n: l.stops })}</p>
      ))}
      <p className="muted">{t('route.xfer', { n: trip.legs.length - 1 })} · {t('route.walk', { n: mins(walk) })} · {firstText(t, timing.first)}</p>
    </RouteCard>
  );
}
