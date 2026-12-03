'use client';
// 방면 상세 (시안 "방면 상세", Direction.dc.html): one way from the 외출 home (/way?near=&k=, the same CDN answer as the home) —
// where to get on (a drawing: me, the road, the stop), its buses soonest first, the train instead, and a once alert for the soonest bus.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft, Footprints, MapPin, TrainFront } from 'lucide-react';
import { DEFAULT_STOPS } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import type { DirStop, DirSubway } from '@/lib/directions.ts';
import { parseLngLat, type LatLng } from '@/lib/geo.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { keptNaverMap, loadNaver, NAVER_KEY, naverOverlay } from '@/lib/naver.ts';
import { ME_HTML } from '@/lib/map-view.ts';
import { LINES } from '@/lib/subway.ts';
import { useNow } from '@/lib/use-now.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { track } from '@/lib/track.ts';
import { stationLabel } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { usePush } from './usePush.ts';
import Tick from './Tick.tsx';
import { busesOf, busNo, busUrl, hubLabel, lineName, stationWhere, stopWhere, trainsOf, trainUrl, useLive, useWays, walkMin, wayName, wayTo, whenText } from './HomeDirections.tsx';

type Tab = 'best' | 'bus' | 'sub';

export default function WayView() {
  const t = useT();
  const lang = useLang();
  useStopNames();
  const [q, setQ] = useState<{ near: string; k: string } | null>(null);
  useEffect(() => { const sp = new URLSearchParams(location.search); setQ({ near: sp.get('near') ?? '', k: sp.get('k') ?? '' }); }, []);
  const me = parseLngLat(q?.near ?? null);
  const geo = useGeo(); // near= is snapped (~100 m): the marker wants where I really am
  const ways = useWays(me ? q!.near : null);
  const w = ways?.find(x => x.key === q?.k);
  const [tab, setTab] = useState<Tab>('best');
  const now = useNow(10_000);
  const live = useLive(w ? [busUrl(w.stop), ...(w.subway ? [trainUrl(w.subway)] : [])] : []);
  const buses = w && busesOf(w, live, now), trains = w?.subway ? trainsOf(w.subway, live, now) : undefined;
  const push = usePush();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const hubs = w ? w.hubs.map(h => hubLabel(h, lang)).join('·') : '';
  const title = w ? wayName(w, ways ?? [], t, lang) : '';
  const top = (
    <div className="wy-top">
      <Link className="wy-back" href="/" aria-label={t('home.way.back')}><ChevronLeft size={24} aria-hidden /></Link>
      <div><h1>{title}</h1><small>{t('home.way.mine')}</small></div>
    </div>
  );
  if (!q || (me && ways === null)) return <div className="page wy">{top}<div className="skeleton wy-skel" /></div>;
  if (!w || !me) return <div className="page wy">{top}<p className="muted wy-gone">{t('home.way.gone')}</p></div>;

  const pick = buses?.find(b => canQuickOnceBus(b.a.locationNo1, b.a.predictTimeSec1));
  const hopsOf = (id: string) => w.routes.find(r => r.id === id)?.hops;
  async function alertPick() {
    if (!pick || busy) return;
    setBusy(true);
    if (push.state === 'off') await push.enable();
    const { a } = pick;
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: w!.stop.region, stationId: w!.stop.id, stationName: w!.stop.name,
        routeId: a.routeId, routeName: a.routeName, staOrder: a.staOrder, threshold: DEFAULT_STOPS }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (r?.ok) {
      track('alert_create', { mode: 'bus', kind: 'once', from: 'way' });
      buzz();
      setDone(String(a.routeId));
      notify(t('alerts.once.savedStops', { name: a.routeName, n: DEFAULT_STOPS, time: d?.endTime ?? '' }));
      return;
    }
    if (r?.status === 401) return requestLogin(t('alerts.login.why'));
    notify(d?.error ?? t('alerts.err.createRetry'));
  }

  const s = w.subway, tr = trains?.[0];
  const showBus = tab !== 'sub', showSub = tab !== 'bus' && !!s;
  return (
    <div className={`page wy${showBus && pick ? ' wy-has-cta' : ''}`}>
      {top}
      {s && (
        <div className="wy-tabs" role="tablist">
          {(['best', 'bus', 'sub'] as const).map(k => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(`home.way.${k}`)}</button>
          ))}
        </div>
      )}
      {showBus && <>
        <section className="wy-map">
          <WayMap me={geo.pos ?? me} stop={w.stop} station={s ?? undefined} fallback={<WayDrawing me={geo.pos ?? me} stop={w.stop} label={stopWhere(w.stop, t)} />} />
          <div className="wy-here">
            <span className="wy-kicker">{t('home.way.here')}</span>
            <b>{stopLabel(w.stop.name)} · {wayTo(w, t, lang)}</b>
            <span className="wy-walk"><Footprints size={16} aria-hidden />{w.stop.across == null ? t('home.way.walk', { n: walkMin(w.stop.d) }) : stopWhere(w.stop, t)}</span>
            <Link className="wy-onmap" href={`/map?stop=${w.stop.region}:${w.stop.id}&at=${w.stop.lng},${w.stop.lat}&name=${encodeURIComponent(w.stop.name)}`}>
              <MapPin size={14} aria-hidden />{t('home.way.onMap')}</Link>
          </div>
        </section>
        <ul className="wy-buses">
          {buses === undefined ? <li><div className="skeleton wy-row-skel" /></li>
            : !buses.length ? <li className="muted">{t('home.way.noBus')}</li>
            : buses.map((b, i) => {
              const hops = hopsOf(String(b.a.routeId));
              return (
                <li key={String(b.a.routeId)}>
                  <Link href={`/bus?${new URLSearchParams({ route: String(b.a.routeId), name: b.a.routeName, s: w.stop.id, rg: w.stop.region })}`}>
                    <span className="wy-badge">{b.a.routeName}</span>
                    <span className="wy-when">
                      <span><b><Tick>{whenText(b.sec, t)}</Tick></b>{i === 0 && <em>{t('home.way.fastest')}</em>}</span>
                      <small>{[b.a.locationNo1 !== null ? t('home.stopsAway', { n: b.a.locationNo1 }) : null,
                        b.a.remainSeatCnt1 !== null && b.a.remainSeatCnt1 >= 0 ? t('home.seats', { n: b.a.remainSeatCnt1 }) : null,
                        hops ? t('home.way.toHub', { hub: hubs, n: hops }) : null].filter(Boolean).join(' · ')}</small>
                    </span>
                  </Link>
                </li>
              );
            })}
        </ul>
      </>}
      {showSub && (
        <Link className="wy-sub" href={`/map?station=${encodeURIComponent(s!.name)}${s!.exit ? `&exit=${encodeURIComponent(s!.exit)}` : ''}`}>
          <span className="wy-sub-ic"><TrainFront size={20} aria-hidden /></span>
          <span className="wy-sub-txt">
            <small className="wy-sub-kicker">{t('home.way.alt')}</small>
            <b>{lineName(s!)} {t('home.dir.way', { name: hubLabel(s!.hub, lang) })} · {trains === undefined ? '…' : tr ? <Tick>{whenText(tr.sec, t)}</Tick> : t('home.way.noTrain')}</b>
            <small>{s!.exit ? `${stationLabel(s!.name, lang)} ${stationWhere(s!, t, lang)}` : stationWhere(s!, t, lang)} · {t('home.way.toHubSt', { hub: hubLabel(s!.hub, lang), n: s!.stops })}</small>
          </span>
        </Link>
      )}
      {showBus && pick && (
        <div className="wy-cta">
          <button type="button" disabled={busy || done === String(pick.a.routeId)} onClick={alertPick}>
            {done === String(pick.a.routeId) ? t('home.pick.alertOn') : t('home.way.cta', { no: busNo(pick.a.routeName, t), n: DEFAULT_STOPS })}
          </button>
        </div>
      )}
    </div>
  );
}

const pill = (text: string, color: string, fg = '#fff') => {
  const d = document.createElement('div');
  d.className = 'wy-mk';
  d.style.background = color;
  d.style.color = fg;
  d.textContent = text;
  return d;
};

/** Naver map: me, the stop to get on at, and the station (its exit) if the way has one; the drawing when the map can't load. */
function WayMap({ me, stop, station, fallback }: { me: LatLng; stop: DirStop; station?: DirSubway; fallback: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const t = useT();
  const lang = useLang();
  const [failed, setFailed] = useState(!NAVER_KEY);
  useEffect(() => {
    if (!NAVER_KEY) return;
    let alive = true;
    const drawn: any[] = []; // the kept map outlives this screen: take off what it drew
    loadNaver(NAVER_KEY, lang).then(naver => {
      if (!alive || !el.current) return;
      const ll = (p: LatLng) => new naver.maps.LatLng(p.lat, p.lng);
      const m = keptNaverMap(naver, 'way', el.current, me, 17).map;
      const bus = getComputedStyle(el.current).getPropertyValue('--c-bus').trim() || '#16a34a';
      drawn.push(new naver.maps.Polyline({ map: m, path: [ll(me), ll(stop)], strokeWeight: 4, strokeColor: '#3ddcff', strokeStyle: 'shortdot', strokeLineCap: 'round' }));
      drawn.push(naverOverlay(naver, m, me, ME_HTML, 4));
      drawn.push(naverOverlay(naver, m, stop, pill(stopLabel(stop.name), bus), 3, 1.3));
      if (station) drawn.push(naverOverlay(naver, m, station, pill(station.exit ? `${stationLabel(station.name, lang)} ${t('subway.esc.exitFull', { n: station.exit })}` : stationLabel(station.name, lang), LINES[station.line]?.color ?? '#555'), 2, 1.3));
      const b = new naver.maps.LatLngBounds(ll(me), ll(me));
      b.extend(ll(stop));
      if (station) b.extend(ll(station));
      m.fitBounds(b, { top: 56, right: 40, bottom: 28, left: 40 });
      if (m.getZoom() > 18) m.setZoom(18, false);
    }, () => alive && setFailed(true));
    return () => { alive = false; drawn.forEach(o => o.setMap(null)); };
  }, [me.lat, me.lng, stop.id, station?.name, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  if (failed) return <>{fallback}</>;
  return <div className="wy-mapbox" ref={el} />;
}

/** The 시안's drawing, from where the stop really is: across the road (the zebra), on my side, or (no facing stop known) a straight walk.
 *  The stop goes left or right of me as it is on the map. */
function WayDrawing({ me, stop, label }: { me: LatLng; stop: DirStop; label: string }) {
  const t = useT();
  const flip = stop.lng < me.lng;
  const X = (x: number) => (flip ? 358 - x : x);
  const path = stop.across === true ? `M${X(96)} 106 C ${X(130)} 106, ${X(170)} 100, ${X(170)} 86 L ${X(170)} 52 C ${X(170)} 40, ${X(210)} 34, ${X(246)} 34`
    : stop.across === false ? `M${X(96)} 106 C ${X(150)} 106, ${X(200)} 108, ${X(236)} 108` : `M${X(96)} 106 L ${X(236)} 60`;
  const pillY = stop.across === true ? 20 : stop.across === false ? 95 : 40;
  return (
    <svg className="wy-svg" viewBox="0 0 358 132" role="img" aria-label={label}>
      {stop.across != null && <>
        <rect className="wy-road" x="0" y="52" width="358" height="34" />
        <line x1="0" y1="69" x2="358" y2="69" stroke="#fff" strokeWidth="2" strokeDasharray="10 8" opacity=".9" />
        {stop.across && <>
          <defs><pattern id="wy-zebra" width="40" height="6" patternUnits="userSpaceOnUse"><rect width="40" height="3" fill="#fff" /></pattern></defs>
          <rect x={X(150) - (flip ? 40 : 0)} y="52" width="40" height="34" fill="url(#wy-zebra)" />
        </>}
      </>}
      <path className="wy-path" d={path} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" />
      <circle className="wy-me" cx={X(96)} cy="106" r="9" opacity=".18" />
      <circle className="wy-me" cx={X(96)} cy="106" r="5" stroke="#fff" strokeWidth="2" />
      <rect className="wy-pill" x={X(236) - (flip ? 58 : 0)} y={pillY} width="58" height="26" rx="13" />
      <text x={X(265)} y={pillY + 18} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{t('home.way.stop')}</text>
      <text className="wy-me-t" x={X(96)} y="126" textAnchor="middle" fontSize="11">{t('home.way.me')}</text>
    </svg>
  );
}
