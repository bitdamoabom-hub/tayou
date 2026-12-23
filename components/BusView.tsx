'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { approaching, findMySeq, isSeoulRoute, stopWindow, withSeats, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { KAKAO_KEY, keptMap, loadKakao } from '@/lib/kakao.ts';
import { keptNaverMap, loadNaver, NAVER_KEY, naverOverlay, naverPinBox } from '@/lib/naver.ts';
import { buzz } from '@/lib/haptics.ts';
import { saveSeen } from '@/lib/seen.ts';
import { pollVisible } from '@/lib/poll.ts';
import { LATE_STOPS } from '@/lib/bus-ride.ts';
import { chipsFor } from '@/lib/community.ts';
import { isDaejeonId, type Region } from '@/lib/region.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { usePlace } from './PlaceTicker.tsx';
import ReportSheet from './ReportSheet.tsx';
import RideAsk, { rememberRide } from './RideAsk.tsx';
import { loadMe } from '@/lib/alerts-client.ts';
import BusRideSheet, { BusRideBanner, cancelBusRide, loadBusRide, type BusRide } from './BusRideSheet.tsx';
import LateRideButton from './LateRideButton.tsx';
import { Bell, Bus, BusFront, Map as MapIcon, Megaphone } from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import type { Key, Tr } from '@/lib/i18n/index.ts';

/** Which bus to show: the route, my stop on it, and (optionally) the bus the user tapped. */
export type BusTarget = { routeId: string; routeName: string; dest?: string | null; stationId: string; staOrder: number | null; plate?: string | null;
  ride?: boolean; // ride: opened from an arrival push, so offer 탔어요 for that plate straight away
  region?: Region | null; stopName?: string | null }; // region: the stop's, for its reports (none = no 제보 here)
type Coming = BusPos & { left: number };

const ROW = 52; // px per stop in the strip; keep in sync with .bv-stop height
const STEP = 20; // stops per 더 보기 tap
const POLL_MS = 30_000;
const SEATS_POLL_MS = 60_000; // GBIS seats (10,000/day): only while the chosen Gyeonggi bus is near
const SEATS_NEAR = 2; // stops
const CROWD: Key[] = ['bus.view.crowd1', 'bus.view.crowd1', 'bus.view.crowd2', 'bus.view.crowd3', 'bus.view.crowd4'];

export async function getJson<T>(url: string): Promise<{ at: number; data: T }> {
  const r = await fetch(url).catch(() => null);
  const d = await r?.json().catch(() => null);
  if (!r?.ok || !d) throw new Error(d?.error === 'quota' ? 'err.busPosQuota' : 'bus.view.loadFail'); // a dictionary key, shown through t()
  return d;
}
// Route stops and shape barely change: once per route per page load (the server caches them for a day too).
const memo = new Map<string, Promise<unknown>>();
export function once<T>(url: string): Promise<T> {
  if (!memo.has(url)) memo.set(url, getJson<T>(url).then(d => d.data, e => { memo.delete(url); throw e; }));
  return memo.get(url) as Promise<T>;
}

const tail = (plate: string) => plate.slice(-4);
/** The nearest box that scrolls (the sheet), else the page. */
const scroller = (el: Element): Element => {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  return document.scrollingElement ?? document.documentElement;
};
const badges = (t: Tr, b: BusPos) => [b.seats !== null ? t('bus.view.seats', { n: b.seats }) : null, b.crowd ? t(CROWD[b.crowd]) : null, b.low ? t('bus.view.low') : null].filter(Boolean).join(' · ');
const hms = (t: number) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

type Props = { target: BusTarget; onAlert?: () => void };

export default function BusView({ target, onAlert }: Props) {
  const t = useT();
  useStopNames();
  const base = `/api/routes/${target.routeId}`;
  const [stops, setStops] = useState<RouteStop[] | null>(null);
  const [buses, setBuses] = useState<BusPos[] | null>(null);
  const [seats, setSeats] = useState<BusPos[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopsError, setStopsError] = useState<string | null>(null);
  const [tab, setTab] = useState<'line' | 'map'>('line');
  const [tick, setTick] = useState(0); // bump = refresh now
  const noPoll = useRef(false); // route without position info: don't spend the quota
  const [ride, setRide] = useState<BusRide | null | undefined>(undefined); // 하차 알림 (undefined = logged out)
  const [riding, setRiding] = useState<string | null>(null); // plate → BusRideSheet
  const [reporting, setReporting] = useState(false);
  const placeKey = target.region ? `bus_stop:${target.region}:${target.stationId}` : null;
  const place = usePlace(placeKey);
  // Logged in per /api/me first: it also drops a session whose account is gone, which the ride API would take and then fail on (11-27)
  useEffect(() => { loadMe().then(u => (u ? loadBusRide().then(setRide) : setRide(undefined)), () => loadBusRide().then(setRide)); }, []);

  useEffect(() => { if (target.routeName) saveSeen({ key: `route:${target.routeId}`, kind: 'route', name: target.routeName, href: `/bus?${new URLSearchParams({ route: target.routeId, name: target.routeName, s: target.stationId,
    ...(target.staOrder ? { o: String(target.staOrder) } : {}), ...(target.region ? { rg: target.region } : {}) })}` }); }, [target.routeId, target.stationId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per route

  useEffect(() => { setStopsError(null); once<RouteStop[]>(`${base}/stops`).then(setStops, e => setStopsError(e.message)); }, [base, tick]);

  // Live positions while the screen is visible; paused in the background, refreshed on return.
  useEffect(() => {
    let alive = true;
    const stop = pollVisible(async () => {
      try {
        const d = await getJson<BusPos[]>(`${base}/positions`);
        if (alive) { setBuses(d.data); setAt(d.at); setError(null); }
      } catch (e) { if (alive) setError((e as Error).message); }
      return noPoll.current ? null : POLL_MS;
    });
    return () => { alive = false; stop(); };
  }, [base, tick]);

  const mySeq = stops ? findMySeq(stops, target.stationId, target.staOrder) : null;
  const coming = buses && mySeq !== null ? approaching(withSeats(buses, seats), mySeq) : null;
  const chosen = coming?.find(b => b.plate === target.plate) ?? coming?.[0] ?? null;
  // 방금 지나간 버스: the pushed plate if it left my stop (up to what the server takes), else the nearest one 1–2 stops past.
  const past = buses && mySeq !== null ? buses.filter(b => b.seq > mySeq && b.seq <= mySeq + LATE_STOPS).sort((a, b) => a.seq - b.seq) : [];
  const passed = past.find(b => b.plate === target.plate) ?? past.find(b => b.seq <= mySeq! + 2) ?? null;
  // From an arrival push: open the sheet once for that plate if it's at my stop or just past it.
  const pushAsked = useRef(false);
  useEffect(() => {
    if (!target.ride || !target.plate || pushAsked.current || ride === undefined || !buses || mySeq === null) return;
    pushAsked.current = true;
    const b = buses.find(x => x.plate === target.plate);
    if (b && b.seq >= mySeq - 1 && b.seq <= mySeq + LATE_STOPS && ride?.plate !== b.plate) setRiding(b.plate);
  }, [target.ride, target.plate, ride, buses, mySeq]);
  const [more, setMore] = useState({ before: 0, after: 0 }); // 더 보기: stops added above and below the window
  useEffect(() => setMore({ before: 0, after: 0 }), [base]);
  const win = stops && mySeq !== null ? stopWindow(stops, mySeq, chosen?.seq, more.before, more.after) : [];
  const first = win[0]?.seq ?? 0, last = win.at(-1)?.seq ?? 0;
  const busY = (b: BusPos) => (b.seq - first) * ROW + (b.at ? 0 : (b.frac ?? 0.5) * ROW);
  const mineY = ((mySeq ?? 0) - first) * ROW, flowY = chosen ? Math.max(0, busY(chosen)) : mineY;
  const restBefore = stops?.filter(s => s.seq < first).length ?? 0, restAfter = stops?.filter(s => s.seq > last).length ?? 0;
  const farther = coming?.filter(b => b.seq < first).length ?? 0;
  const myName = stops?.find(s => s.seq === mySeq)?.name;
  const unsupported = !!stops && mySeq === null;
  noPoll.current = unsupported;

  // Positions (TAGO) carry no seats: ask GBIS once a minute while the chosen bus is within 2 stops.
  const seatsNear = !isSeoulRoute(target.routeId) && !isDaejeonId(target.routeId) && !!chosen && chosen.left <= SEATS_NEAR;
  useEffect(() => {
    if (!seatsNear) return;
    let alive = true;
    const stop = pollVisible(async () => {
      try { const d = await getJson<BusPos[]>(`${base}/seats`); if (alive) setSeats(d.data); } catch { /* seats are extra */ }
      return SEATS_POLL_MS;
    });
    return () => { alive = false; stop(); };
  }, [base, seatsNear]);

  // Bring the chosen bus (or my stop) into view once the first positions land.
  const strip = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !coming || tab !== 'line') return;
    const el = strip.current?.querySelector('.bv-bus.chosen') ?? strip.current?.querySelector('.bv-stop.mine');
    if (!el) return;
    scrolled.current = true;
    el.scrollIntoView({ block: 'center' });
  });
  // 이전 정류장 더 보기 adds rows above: keep the stop that was on top where it was on screen.
  const anchor = useRef<{ seq: number; top: number } | null>(null);
  const showEarlier = () => {
    const el = strip.current?.querySelector(`[data-seq="${first}"]`);
    anchor.current = el ? { seq: first, top: el.getBoundingClientRect().top } : null;
    setMore(m => ({ ...m, before: m.before + STEP }));
  };
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = a && strip.current?.querySelector(`[data-seq="${a.seq}"]`);
    if (!a || !el) return;
    anchor.current = null;
    scroller(el).scrollBy(0, el.getBoundingClientRect().top - a.top);
  });

  const summary = !chosen ? null
    : chosen.left === 0 ? t('bus.view.atMine')
    : t(chosen.at ? 'bus.stopsAway' : 'bus.view.awayMoving', { n: chosen.left });

  return (
    <div className="bv">
      <div className="bv-head">
        <div className="grow">
          <h2>{t('bus.route', { route: target.routeName })} <span className="muted">{target.dest ? t('bus.dir', { dir: stopLabel(target.dest) }) : ''}</span></h2>
          {myName && <div className="muted ellipsis">{t('bus.view.fromStop', { name: myName })}</div>}
        </div>
        <button className="refresh" onClick={() => { setTick(t => t + 1); buzz(); }} aria-label={t('bus.view.refresh')}>
          {at ? t('bus.view.asOf', { time: hms(at) }) : t('bus.loading')} · ↻
        </button>
      </div>

      {summary && <div className="bv-summary"><b>{tail(chosen!.plate)}</b> {summary}{badges(t, chosen!) ? <span className="muted"> · {badges(t, chosen!)}</span> : null}</div>}
      {placeKey && (
        <div className="bv-reports">
          {chipsFor(place.groups ?? [], target.routeId, t).map(c => <span key={c.text} className={`rp-chip ${c.tone}`} style={{ marginLeft: 0 }}><Megaphone size={13} aria-hidden /> {c.text}</span>)}
          <button className="pill tap-pill" onClick={() => (ride === undefined ? requestLogin('login.why.report') : setReporting(true))}><Megaphone size={14} aria-hidden /> {t('bus.report')}</button>
        </div>
      )}
      {/* 화면 안에서 묻기: opened from an arrival push */}
      {target.ride && placeKey && ride !== undefined && (
        <RideAsk askKey={`bus-${target.routeId}`} question={t('bus.view.askHow')} place={placeKey} placeName={target.stopName || myName || ''} mode="bus"
          targetId={target.routeId} targetName={target.routeName} onDone={() => place.reload(true)} />
      )}
      {ride && ride.routeId === target.routeId && <BusRideBanner ride={ride} onCancel={() => { cancelBusRide(); setRide(null); buzz(); }} />}
      {/* 탔어요 handoff: prominent 1-tap banner when opened from arrival push or bus is within 3 stops */}
      {ride !== undefined && chosen && (target.ride || chosen.left <= 3) && ride?.plate !== chosen.plate && (
        <button className="bv-handoff" onClick={() => setRiding(chosen.plate)}>
          <span className="bv-handoff-ic"><Bus size={18} aria-hidden /></span>
          <span className="grow">
            <b>{t('bus.view.rideBtn', { plate: tail(chosen.plate) })}</b>
            <small>{t('bus.view.rideSub')}</small>
          </span>
        </button>
      )}
      {ride !== undefined && passed && ride?.plate !== passed.plate && (
        <LateRideButton icon={Bus} title={t('bus.view.lateTitle', { plate: tail(passed.plate) })} sub={t('bus.view.tellOff')} onClick={() => setRiding(passed.plate)} />
      )}
      {reporting && placeKey && (
        <ReportSheet place={placeKey} placeName={target.stopName || myName || ''} mode="bus" targets={[{ id: target.routeId, name: target.routeName }]} target={target.routeId}
          onClose={() => setReporting(false)} onSaved={() => { setReporting(false); place.reload(true); }} />
      )}
      {riding && (
        <BusRideSheet bus={{ routeId: target.routeId, routeName: target.routeName, stationId: target.stationId, staOrder: target.staOrder, plate: riding }}
          onClose={() => setRiding(null)} onSaved={r => { setRide(r); setRiding(null); buzz();
            if (placeKey) rememberRide('bus', { place: placeKey, placeName: target.stopName || '', targetId: r.routeId, targetName: r.routeName }); }} />
      )}
      {(stopsError ?? error) && !unsupported && (
        <p className="error">{t((stopsError ?? error) as Key)} <button className="link-btn" onClick={() => setTick(n => n + 1)}>{t('common.retry')}</button></p>
      )}
      {unsupported && <p className="muted">{t(stops!.length ? 'bus.view.notOnRoute' : 'bus.view.noPositions')}</p>}
      {!unsupported && buses?.length === 0 && <p className="muted">{t('bus.view.noneRunning')}</p>}
      {!unsupported && buses && buses.length > 0 && coming?.length === 0 && <p className="muted">{t('bus.view.noneComing')}</p>}

      {!unsupported && <div className="seg bv-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'line'} onClick={() => setTab('line')}>{t('bus.view.line')}</button>
        <button role="tab" aria-selected={tab === 'map'} onClick={() => setTab('map')}><MapIcon size={16} aria-hidden /> {t('tab.map')}</button>
      </div>}

      {!stops && !stopsError && <div aria-label={t('bus.loading')}>{[0, 1, 2, 3].map(i => <div key={i} className="skeleton row-skel" />)}</div>}

      {tab === 'line' && win.length > 0 && (
        <>
          {restBefore > 0 && (
            <button className="link-btn bv-more" onClick={showEarlier}>
              {t('bus.view.moreBefore', { n: Math.min(STEP, restBefore) })}{farther > 0 && <span className="muted"> · {t('bus.view.farther', { n: farther })}</span>}
            </button>
          )}
          <div className="bv-line" ref={strip} style={{ height: win.length * ROW }}>
            {/* which way the bus runs: light sliding from it to my stop, then a chevron past it */}
            {chosen && <i className="bv-flow" style={{ top: flowY + ROW / 2, height: mineY - flowY }} aria-hidden />}
            {last > mySeq! && <i className="bv-dir" style={{ top: mineY + ROW }} aria-hidden />}
            {win.map(s => (
              <div key={s.seq} data-seq={s.seq} className={`bv-stop${s.seq === mySeq ? ' mine' : s.seq > mySeq! ? ' after' : ''}`}>
                <i className="dot" aria-hidden />
                {/* mine and 기점/종점: the badge goes under the name so the name never gets cut for it */}
                <span className="bv-nm"><span className="nm ellipsis">{stopLabel(s.name)}</span>
                  {s.seq === mySeq ? <span className="me">{t('bus.view.mine')}</span>
                    : s === stops![0] ? <span className="end">{t('bus.view.firstStop')}</span>
                    : s === stops!.at(-1) ? <span className="end">{t('bus.view.lastStop')}</span> : null}
                </span>
              </div>
            ))}
            {coming?.filter(b => b.seq >= first).map(b => (
              <div key={b.plate} className={`bv-bus${b === chosen ? ' chosen' : ''}`}
                style={{ transform: `translateY(${busY(b)}px)` }}
                aria-label={`${b.plate} ${t('bus.stopsAway', { n: b.left })}`}>
                <i className="mk" aria-hidden><BusFront size={15} /></i>
                <span className="lb">{tail(b.plate)}{badges(t, b) ? ` · ${badges(t, b)}` : ''}</span>
              </div>
            ))}
          </div>
          {restAfter > 0 && (
            <button className="link-btn bv-more" onClick={() => setMore(m => ({ ...m, after: m.after + STEP }))}>
              {t('bus.view.moreAfter', { n: Math.min(STEP, restAfter), left: restAfter })}
            </button>
          )}
        </>
      )}

      {tab === 'map' && stops && mySeq !== null && <BusRouteMap base={base} stops={stops} win={win} mySeq={mySeq} coming={coming ?? []} chosen={chosen} />}

      {onAlert && (
        <div className="sheet-actions">
          <button className="btn block" onClick={onAlert}><Bell size={16} aria-hidden /> {t('bus.view.makeAlert')}</button>
        </div>
      )}
    </div>
  );
}

/** Where a bus is on the map: its GPS (Seoul), else on its stop or halfway to the next one (GBIS has no GPS). */
function busPoint(stops: RouteStop[], b: BusPos) {
  if (b.gps && b.gps.x > 0) return b.gps;
  const i = stops.findIndex(s => s.seq === b.seq);
  if (i < 0) return null;
  const a = stops[i], n = stops[i + 1];
  return b.at || !n ? { x: a.x, y: a.y } : { x: (a.x + n.x) / 2, y: (a.y + n.y) / 2 };
}

function BusRouteMap({ base, stops, win, mySeq, coming, chosen }:
  { base: string; stops: RouteStop[]; win: RouteStop[]; mySeq: number; coming: Coming[]; chosen: Coming | null }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const engine = useRef<'naver' | 'kakao' | null>(null);
  const marks = useRef(new Map<string, any>());
  const t = useT();
  const lang = useLang();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!NAVER_KEY && !KAKAO_KEY) return setError(t('bus.view.noMap'));
    let alive = true;
    const drawn: any[] = []; // the kept map outlives this screen: take off what it drew
    const loadSdk = async (): Promise<{ kind: 'naver' | 'kakao'; sdk: any }> => {
      if (NAVER_KEY) {
        try { return { kind: 'naver', sdk: await loadNaver(NAVER_KEY, lang) }; } catch { /* fall back to Kakao */ }
      }
      if (KAKAO_KEY) return { kind: 'kakao', sdk: await loadKakao(KAKAO_KEY) };
      throw new Error('no map');
    };
    Promise.all([loadSdk(), once<number[]>(`${base}/line`).catch(() => [])]).then(([{ kind, sdk }, line]) => {
      if (!alive || !el.current) return;
      engine.current = kind;
      if (kind === 'naver') {
        const ll = (x: number, y: number) => new sdk.maps.LatLng(y, x);
        const m = map.current = keptNaverMap(sdk, 'route', el.current, { lat: win[0].y, lng: win[0].x }, 14).map;
        const path = [];
        for (let i = 0; i < line.length; i += 2) path.push(ll(line[i], line[i + 1]));
        if (path.length) drawn.push(new sdk.maps.Polyline({ map: m, path, strokeWeight: 5, strokeColor: '#3ddcff', strokeOpacity: 0.55 }));
        for (const s of win) {
          const mine = s.seq === mySeq;
          drawn.push(naverOverlay(sdk, m, { lat: s.y, lng: s.x },
            mine ? `<div class="bv-mk-mine">${t('bus.view.mine')}</div>` : `<div class="bv-mk-stop"></div>`, mine ? 3 : 1, mine ? 1.3 : 0.5));
        }
        const bounds = new sdk.maps.LatLngBounds(ll(win[0].x, win[0].y), ll(win[0].x, win[0].y));
        for (const s of win) bounds.extend(ll(s.x, s.y));
        m.fitBounds(bounds, { top: 40, right: 30, bottom: 40, left: 30 });
      } else {
        const ll = (x: number, y: number) => new sdk.maps.LatLng(y, x);
        const m = map.current = keptMap(sdk, 'route', el.current, { lat: win[0].y, lng: win[0].x }, 5).map;
        const path = [];
        for (let i = 0; i < line.length; i += 2) path.push(ll(line[i], line[i + 1]));
        if (path.length) drawn.push(new sdk.maps.Polyline({ map: m, path, strokeWeight: 5, strokeColor: '#3ddcff', strokeOpacity: 0.55 }));
        for (const s of win) {
          const mine = s.seq === mySeq;
          drawn.push(new sdk.maps.CustomOverlay({ map: m, position: ll(s.x, s.y), zIndex: mine ? 3 : 1, yAnchor: mine ? 1.3 : 0.5,
            content: mine ? `<div class="bv-mk-mine">${t('bus.view.mine')}</div>` : `<div class="bv-mk-stop"></div>` }));
        }
        const bounds = new sdk.maps.LatLngBounds();
        for (const s of win) bounds.extend(ll(s.x, s.y));
        m.setBounds(bounds, 40, 30, 40, 30);
      }
      setReady(true);
    }, () => alive && setError(t('bus.view.mapFail')));
    const bus = marks.current;
    return () => { alive = false; drawn.forEach(o => o.setMap(null)); bus.forEach(o => o.setMap(null)); bus.clear(); };
    // the map is built once; buses move in the effect below
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    const seen = new Set<string>();
    if (engine.current === 'naver') {
      const { naver } = window;
      if (!naver?.maps) return;
      for (const b of coming) {
        const p = busPoint(stops, b);
        if (!p) continue;
        seen.add(b.plate);
        const pos = new naver.maps.LatLng(p.y, p.x);
        const html = `<div class="bv-mk${b === chosen ? ' chosen' : ''}">🚌 ${tail(b.plate)}</div>`;
        const old = marks.current.get(b.plate);
        if (old) { old.setPosition(pos); old.setIcon({ content: naverPinBox(html, 0.5), anchor: new naver.maps.Point(0, 0) }); }
        else marks.current.set(b.plate, naverOverlay(naver, map.current, { lat: p.y, lng: p.x }, html, 5, 0.5));
      }
    } else {
      const { kakao } = window;
      for (const b of coming) {
        const p = busPoint(stops, b);
        if (!p) continue;
        seen.add(b.plate);
        const pos = new kakao.maps.LatLng(p.y, p.x);
        const html = `<div class="bv-mk${b === chosen ? ' chosen' : ''}">🚌 ${tail(b.plate)}</div>`;
        const old = marks.current.get(b.plate);
        if (old) { old.setPosition(pos); old.setContent(html); }
        else marks.current.set(b.plate, new kakao.maps.CustomOverlay({ map: map.current, position: pos, content: html, zIndex: 5 }));
      }
    }
    for (const [plate, o] of marks.current) if (!seen.has(plate)) { o.setMap(null); marks.current.delete(plate); }
  }, [ready, coming, chosen, stops]);

  return (
    <div className="bv-map" data-sheet-nodrag>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {!ready && !error && <div className="map-loading skeleton" aria-hidden />}
      {error && <p className="error" style={{ position: 'absolute', inset: 16 }}>{error}</p>}
    </div>
  );
}
