'use client';
// The bus stop screen: the picked bus's panel in its type's colour (BusSign), every bus coming below, its 알림·탔어요 at the bottom; what is used
// now and then folds under the list. Same family as the station screen (Subway.tsx). Design: docs/design/bus-samples-2026-12-24 (1)
import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, Bus, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, Ellipsis, Footprints, Map as MapIcon, MapPin, Megaphone, Moon, PenLine, Pencil, Pin, Search, Star, TrainFront } from 'lucide-react';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, etaBand, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { saveSeen } from '@/lib/seen.ts';
import { useFavorites, useLocalFavoriteCount, sameStop, renameFavorite, favLabel, togglePin, setWalkMin, toggleFavorite, type Favorite } from '@/lib/favorites.ts';
import { notify } from '@/lib/fav-store.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { saveMode } from '@/lib/mode.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { byDistance, distM, formatDist, sideOf, snapNear } from '@/lib/geo.ts';
import { arrivalPollMs, lateOnce, pollVisible } from '@/lib/poll.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherText } from '@/lib/weather.ts';
import { congestName, roadSlow } from '@/lib/city.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopKo, stopLabel, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import type { Key, Tr } from '@/lib/i18n/index.ts';

const REFRESH_MS = 30_000; // same as the station sheet; only the selected stop is polled (daily API quota)
import { busesJustLeft, type LeftBus } from '@/lib/just-left.ts';
import { busKey, hasInfo, linkedStop, pickMyBus, pickStartStop, stopHref, watches, soonBuses, splitNoInfo, SOON_COUNT } from '@/lib/my-bus.ts';
import { routeParts } from '@/lib/near-stops.ts';
import { chipsFor } from '@/lib/community.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import PlaceTicker, { usePlace } from './PlaceTicker.tsx';
import { CitySheet, incidentTicks } from './CityInfo.tsx';
import { cityQuery, useCity } from '@/lib/use-city.ts';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import WriteSheet from './WriteSheet.tsx';
import { AfterRideAsk, rememberRide } from './RideAsk.tsx';
import { useMyPlaces } from '@/lib/community-client.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadAlerts, loadMe, statusOf, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import BusSign, { RouteNo } from './BusSign.tsx';
import { useBusLine } from './useBusLine.ts';
import { Fold, Item } from './SignParts.tsx';
import WalkSheet from './WalkSheet.tsx';
import type { Station } from './StationSheet.tsx';
import AlertForm from './AlertForm.tsx';
import LoadError from './LoadError.tsx';
import OnceSheet from './OnceSheet.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import Sheet, { goFromSheet } from './Sheet.tsx';
import BusView from './BusView.tsx';
import BusRideSheet, { BusRideBanner, cancelBusRide, loadBusRide, type BusRide } from './BusRideSheet.tsx';
import LateRideButton from './LateRideButton.tsx';

const NEAR_COUNT = 5;
const WALK_MAX_M = 1500; // a stop looked up on the map from farther away: no walk time (walkMinFromDist stops at 30 min)
const NEAR = 'near'; // selKey of the "가까운 정류장" chip: the closest stop
const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const; // same line icons as the subway screen

type NearStop = Station & { dist: number };

const mins = (t: Tr, sec: number) => (sec < 60 ? t('bus.soon') : t('bus.min', { n: Math.round(sec / 60) }));
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function MyBuses() {
  const t = useT();
  useStopNames();
  const router = useRouter();
  const favorites = useFavorites();
  const [selKey, setSelKey] = useState<string | null>(null);
  const [linked, setLinked] = useState<Station | null>(null); // the stop a stop sheet's bus row opened: any stop, not only a favorite or near
  const [tapped, setTapped] = useState<string | null>(null); // … and that bus (busKey), on top until another stop is picked
  // /buses?stop=gg:200000078 (a home favorite card, or lib/my-bus.ts stopHref): open that stop. Before the first paint: the screen slides in with its stop on it.
  useLayoutEffect(() => { const q = new URLSearchParams(location.search), s = q.get('stop'); if (s) setSelKey(s); setLinked(linkedStop(q)); setTapped(q.get('bus')); if (q.get('tab') === 'story') setStory(true); }, []); // tab=story: home's 제보 line
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last' } | null>(null);
  const [once, setOnce] = useState<{ arrival: Arrival | null } | null>(null); // 한 번만 sheet, with the bus when one was tapped
  const [kinds, setKinds] = useState<{ arrival: Arrival | null } | null>(null); // 알림 받기: which kind (then which bus when null)
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [ride, setRide] = useState<BusRide | null | undefined>(undefined); // 하차 알림 in progress (undefined = not known yet)
  const [riding, setRiding] = useState<Arrival | null>(null); // 탔어요 → BusRideSheet
  const [every, setEvery] = useState(false); // the whole list, not only the soonest; remembered only while on this stop
  const [story, setStory] = useState(false); // 제보와 이야기 open
  const [menu, setMenu] = useState<'stop' | 'more' | null>(null); // the header's two sheets
  const [report, setReport] = useState<{ target: string | null } | null>(null); // 📣 제보 sheet
  const talkRef = useRef<HTMLDivElement>(null), panelRef = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false); // ✏️ 글쓰기 sheet
  const my = useMyPlaces(writing); // only for the write sheet
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => { if (!flash) return; const x = setTimeout(() => setFlash(null), 3000); return () => clearTimeout(x); }, [flash]);
  const [alias, setAlias] = useState<string | null>(null); // non-null = editing the selected stop's alias
  const [walk, setWalk] = useState(false);
  const [ready, setReady] = useState(false); // login and alerts known: the start stop won't jump after this
  const geo = useGeo();
  const [near, setNear] = useState<NearStop[] | null>(null);
  const localCount = useLocalFavoriteCount();

  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p);
    fetch(`/api/stations?near=${q.lng},${q.lat}&r=1000`).then(r => r.json())
      .then(d => startTransition(() => setNear(byDistance(p, (d.stations ?? []) as Station[]).slice(0, NEAR_COUNT))), () => setNear([]));
  }, [geo.pos]);

  // Alerts being watched right now: they decide which stop opens first (until the user picks one) and which bus is "내 버스".
  const watching = me ? alerts.filter(a => statusOf(a, me.pausedUntil) === 'watching') : [];
  const startKey = me && favorites?.length ? pickStartStop(favorites, watching) ?? `${favorites[0].region}:${favorites[0].id}` : NEAR;
  // A stop key from a link that's no longer a favorite (unsaved, or never was) opens the start stop instead of an empty screen.
  const linkKey = linked && `${linked.region}:${linked.id}`;
  const stale = !!selKey && selKey !== linkKey && selKey !== NEAR && !selKey.startsWith('near:') && !!favorites && !favorites.some(f => `${f.region}:${f.id}` === selKey);
  const key = (!stale && selKey) || startKey;
  const onLink = !!linked && key === linkKey && !favorites?.some(f => sameStop(f, linked)); // a favorite shows as one
  const nearSel = onLink ? { ...linked, dist: geo.pos ? distM(geo.pos, linked) : null }
    : key === NEAR ? near?.[0] : near?.find(s => `near:${s.region}:${s.id}` === key);
  // A nearby stop walks by distance; a favorite keeps its own walk time and ★.
  const sel: Favorite | null = (!ready || favorites === null) && !selKey ? null
    : nearSel ? { ...nearSel, walkMin: nearSel.dist === null || nearSel.dist > WALK_MAX_M ? undefined : walkMinFromDist(nearSel.dist, false) }
    : favorites?.find(f => `${f.region}:${f.id}` === key) ?? null;
  const isFav = !!sel && !!favorites?.some(f => sameStop(f, sel));
  const nearMode = onLink || key === NEAR || key.startsWith('near:');
  const nearOn = onLink ? near?.findIndex(s => s.id === linked.id) ?? -1 : -1; // the linked stop is one of the near chips
  const arrivals = useArrivals(sel);
  const now = useNow(1000), left = (sec: number) => (arrivals.at ? secLeft(sec, arrivals.at.getTime(), now) : sec);
  useEffect(() => { if (sel) recordOpen(`bus:${sel.region}:${sel.id}`, kstNow(new Date())); }, [sel?.region, sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
  // only a stop I picked, not the one the screen opened by itself
  useEffect(() => { if (sel && selKey && selKey !== NEAR) saveSeen({ key: `stop:${sel.region}:${sel.id}`, kind: 'stop', name: sel.name, href: stopHref(sel) }); }, [sel?.region, sel?.id, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = sel && arrivals.list ? pickMyBus(arrivals.list, sel, watching, tapped) : null;
  const line = useBusLine(sel?.id ?? null, pick?.arrival ?? null);
  const { live, noInfo } = splitNoInfo(arrivals.list ?? []);
  const placeKey = sel ? `bus_stop:${sel.region}:${sel.id}` : null;
  const place = usePlace(placeKey);
  const groups = place.groups ?? [];

  const reloadAlerts = () => { loadAlerts().then(setAlerts, () => {}); loadMe().then(setMe, () => {}); }; // after a save (me: alerts left); a failed reload keeps what's shown
  const [meErr, setMeErr] = useState(false); // login or my alerts failed: arrivals still show, the alert status can't
  const loadMine = () => {
    setMeErr(false);
    loadMe().then(async u => { startTransition(() => setMe(u)); if (u) { loadBusRide().then(r => startTransition(() => setRide(r ?? null))); const l = await loadAlerts(); startTransition(() => setAlerts(l)); } })
      .catch(() => setMeErr(true)).finally(() => startTransition(() => setReady(true)));
  };
  useEffect(() => { saveMode('bus'); loadMine(); }, []);

  const alertFor = (a: Arrival) => sel && alerts.find(x => sameStop({ region: x.region, id: x.station_id }, sel) && watches(x, a) && x.kind !== 'last');
  // 탔어요 once the bus is at my stop or one away (the server finds which bus by plate, ±1 stop).
  const canRide = (a: Arrival) => a.locationNo1 !== null && a.locationNo1 <= 1 && a.predictTimeSec1 !== null;
  /** 도착 (the position feed has the picked bus at my stop) · 곧 도착 · 3분 · 약 3분 (only its stops are known). */
  const timeOf = (a: Arrival): string => {
    const b = etaBand(a.predictTimeSec1, a.locationNo1);
    if (!b) return t('bus.noInfo');
    if (a === pick?.arrival && line.here) return t('subway.sign.at');
    const sec = left(b.eta);
    return b.estimated && sec >= 60 ? t('subway.minAbout', { n: Math.round(sec / 60) }) : mins(t, sec);
  };
  const nextOf = (a: Arrival) => (a.predictTimeSec2 !== null ? mins(t, left(a.predictTimeSec2)) : null);
  const choose = (k: string) => { setSelKey(k); setTapped(null); setEvery(false); setStory(false); setMenu(null); buzz(); };
  const choosePick = (a: Arrival) => { setTapped(busKey(a)); buzz(); panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const openReport = (target: string | null) => (me === null ? requestLogin('login.why.report') : setReport({ target }));
  const openStory = () => { setStory(true); requestAnimationFrame(() => talkRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };
  // ?tab=story: once the stop's rows are on screen
  useEffect(() => { if (story && arrivals.at) talkRef.current?.scrollIntoView({ block: 'start' }); }, [!!arrivals.at]); // eslint-disable-line react-hooks/exhaustive-deps -- the first rows only
  const total = live.length + noInfo.length;
  const soonList = soonBuses(live, isFav ? sel?.pinned : undefined, new Set(alerts.filter(x => sel && sameStop({ region: x.region, id: x.station_id }, sel)).flatMap(x => [Number(x.route_id), ...(x.also_routes ?? []).map(r => r.routeId)])));
  const shown = every || total <= SOON_COUNT + 1 ? [...live, ...noInfo] : soonList;
  const stopAlerts = sel ? alerts.filter(x => sameStop({ region: x.region, id: x.station_id }, sel)).length : 0;
  const talk = groups.length + (place.posts?.length ?? 0);
  const targets = [...new Map(live.map(a => [String(a.routeId), { id: String(a.routeId), name: a.routeName }])).values()];

  const weather = useWeather(sel);
  const city = useCity(cityQuery(sel));
  const [cityOpen, setCityOpen] = useState(false);
  const ticks = incidentTicks(city, now, t);
  const setWalkHere = () => (isFav && !nearMode ? setWalk(true) : notify('bus.my.walkFavOnly'));
  const row = (a: Arrival) => {
    const al = alertFor(a), next = nextOf(a), time = timeOf(a), on = a === pick?.arrival;
    return (
      <button type="button" key={busKey(a)} className="bs-row" aria-pressed={on} onClick={() => choosePick(a)}>
        <span className={`bs-no ${a.tone ?? 'blue'}${routeParts(a.routeName)[0].length > 5 ? ' long' : ''}`}><RouteNo no={a.routeName} /></span>
        <span className="bs-to">
          <b>{a.routeDestName && t('bus.dir', { dir: stopLabel(a.routeDestName) })}</b>
          <small>
            {!hasInfo(a) ? null : on && line.here ? t('bus.sign.open') : a.locationNo1 ? t('bus.stopsAway', { n: a.locationNo1 }) : t('bus.soon')}
            {al && <span className="bs-al"><Bell size={12} aria-hidden />{t(al.once_on ? 'bus.my.once' : al.active ? 'bus.my.on' : 'bus.my.off')}</span>}
            {a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null && <span>{t('bus.my.seats', { n: a.remainSeatCnt1 })}</span>}
            {chipsFor(groups, String(a.routeId), t).map(c => <span key={c.text} className={`rp-chip ${c.tone}`}>{c.text}</span>)}
          </small>
        </span>
        <span className={`bs-tm${hasInfo(a) ? '' : ' none'}`}><b className={/\d/.test(time) ? undefined : 'w'}>{time}</b>{next && <small>{t('bus.next', { time: next })}</small>}</span>
      </button>
    );
  };
  const cur = pick?.arrival, curAlert = cur && alertFor(cur), rideNow = !!cur && canRide(cur);
  const where = sel && [stopKo(sel), sel.toward && t('bus.dir', { dir: stopToward(sel)! }), sel.mobile_no?.trim()].filter(Boolean).join(' · ');

  return (
    <div className="page sw">
      <header className="sw-hd">
        <Link className="sw-ib" href="/" aria-label={t('subway.sign.home')}><ChevronLeft size={22} aria-hidden /></Link>
        {sel && alias !== null ? (
          <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameFavorite(sel, alias); setAlias(null); }}>
            <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder={t('bus.my.aliasPh')}
              aria-label={t('bus.my.aliasLabel', { name: stopLabel(sel.name) })} enterKeyHint="done" />
            <button className="btn">{t('bus.save')}</button>
            <button type="button" className="btn ghost" onClick={() => setAlias(null)}>{t('bus.cancel')}</button>
          </form>
        ) : (
          <>
            <h1>
              <button type="button" onClick={() => { setMenu('stop'); buzz(); }} aria-haspopup="dialog">
                <span>{sel ? stopTitle(sel) : t('bus.my.title')}{sel?.alias && <small>{sel.alias}</small>}</span><ChevronDown size={18} aria-hidden />
              </button>
            </h1>
            {sel && (
              // tap again = unsave; a removed favorite falls back to the start stop
              <button type="button" className={`sw-ib${isFav ? ' on' : ''}`} aria-pressed={isFav} aria-label={t('bus.my.fav')}
                onClick={() => { if (isFav && !nearMode && key !== linkKey) setSelKey(null); toggleFavorite(sel); buzz(); }}><Star size={22} strokeWidth={1.75} aria-hidden /></button>
            )}
            <button type="button" className="sw-ib" aria-label={t('subway.sign.more')} aria-haspopup="dialog" onClick={() => { setMenu('more'); buzz(); }}><Ellipsis size={22} aria-hidden /></button>
          </>
        )}
      </header>
      {where && <p className="bs-where">{where}</p>}

      {meErr && <LoadError what={t('bus.my.errAlerts')} onRetry={loadMine} />}
      {me === null && localCount > 0 && (
        <div className="card nudge-band">
          <p>{t('bus.my.keepLocal', { n: localCount })}</p>
          <a className="btn block google" href="/login?go=1&next=/buses">{t('common.google')}</a>
        </div>
      )}
      {ride === null && <AfterRideAsk mode="bus" riding={false} />}
      {ride && <BusRideBanner ride={ride} onCancel={() => { cancelBusRide(); setRide(null); buzz(); }} />}

      {nearMode && !nearSel && (
        geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t('bus.my.allowLoc')}</button>
        : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton bs-skel" />
        : <div className="card empty"><p>{t('bus.my.noLoc')}</p><Link className="btn" href="/map">{t('bus.my.findOnMap')}</Link></div>
      )}
      {(sel ? !arrivals.list && !arrivals.error : !nearMode || !!nearSel) && <div className="skeleton bs-skel" />}

      {sel && (
        <>
          {arrivals.error && !arrivals.list && <div className="card"><p className="error" style={{ margin: 0 }}>{t(arrivals.error as Key)}</p></div>}
          {arrivals.error && arrivals.at && staleLabel(arrivals.at.getTime(), now, t) && <p className="sw-note">{staleLabel(arrivals.at.getTime(), now, t)}</p>}
          {arrivals.list && !live.length && <div className="card"><p className="muted" style={{ margin: 0 }}>{t('bus.noBuses')}</p></div>}
          {cur && arrivals.at && (
            <div ref={panelRef} className="bs-hold">
              <BusSign paid={limitPlan(me?.plan ?? 'free', plansOn()) === 'paid'} stop={sel} pick={pick} line={line} time={timeOf(cur)} next={nextOf(cur)} fetchedAt={arrivals.at}
                reports={chipsFor(groups, String(cur.routeId), t)} onWalk={setWalkHere} onView={() => { setBus(cur); buzz(); }} onReport={() => openReport(String(cur.routeId))} />
            </div>
          )}
          {/* 방금 떠난 버스: got on, then opened the app as it pulled out */}
          {me && arrivals.left.filter(l => l.a.plateNo1 !== ride?.plate).map(({ a }) => (
            <LateRideButton key={a.routeId} icon={Bus} title={t('bus.my.lateTitle', { route: a.routeName })}
              sub={t('bus.my.lateSub', { plate: a.plateNo1!.slice(-4) })} onClick={() => setRiding(a)} />
          ))}
          {!!(ticks.length || talk) && <PlaceTicker groups={place.groups} posts={place.posts} acc={ticks} onAcc={() => setCityOpen(true)} onOpen={openStory} onReport={() => openReport(null)} />}

          {total > 0 && (
            <section className="bs-list" aria-label={t('bus.my.list')}>
              <h2>{t('bus.sign.coming')}<small>{t('bus.sign.routes', { n: total })}</small></h2>
              {shown.map(row)}
              {total > SOON_COUNT + 1 && (
                <button type="button" className="bs-more" aria-expanded={every} onClick={() => { setEvery(!every); buzz(); }}>{every ? t('bus.sign.fold') : t('bus.sign.rest', { n: total - soonList.length })}</button>
              )}
            </section>
          )}

          {arrivals.at && (
            <div className="sw-rows">
              <div ref={talkRef}>
                <Fold label={t('subway.sign.talk')} value={!place.groups ? '' : talk ? t('subway.sign.count', { n: talk }) : t('subway.sign.none')} open={story} onToggle={setStory}>
                  <div className="section-title"><span>{t('bus.my.nowHour')}</span>
                    <button className="link-btn" onClick={() => openReport(cur ? String(cur.routeId) : null)}><Megaphone {...IC} /> {t('bus.report')}</button></div>
                  {place.groups ? <ReportList groups={groups} targets={targets} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
                  <div className="section-title"><span>{t('bus.my.stories')}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span>
                    <button className="link-btn" onClick={() => (me === null ? requestLogin('login.why.post') : setWriting(true))}><PenLine {...IC} /> {t('bus.my.write')}</button></div>
                  {place.posts ? <PostList posts={place.posts} showPlace={false} more={!!place.posts.length && <a className="cm-more" href="/town">{t('subway.moreTown')}</a>} /> : <div className="skeleton card-skel" />}
                </Fold>
              </div>
              {(weather || city?.place) && (
                <button type="button" className="sw-row" disabled={!city?.place?.congest} onClick={() => setCityOpen(true)}>
                  <span>{t('bus.sign.around')}</span>
                  <b>{[weather && weatherText(weather, t), city?.place?.congest && congestName(city.place.congest, t),
                    city?.place?.road && roadSlow(city.place.road.idx) && t(city.place.road.idx === '정체' ? 'home.city.roadJam' : 'home.city.roadSlow')].filter(Boolean).join(' · ')}
                    <small>{[weather && t('bus.my.kma'), city?.place && t('home.city.src')].filter(Boolean).join(' · ')}</small></b>
                  {city?.place?.congest && <ChevronRight {...IC} />}
                </button>
              )}
              {me && <Link className="sw-row" href="/alerts"><span>{t('bus.sign.alerts')}</span><b>{stopAlerts ? t('subway.sign.count', { n: stopAlerts }) : t('bus.sign.noAlerts')}</b><ChevronRight {...IC} /></Link>}
            </div>
          )}
          {arrivals.at && (
            <button className="refresh" onClick={() => { arrivals.refresh(); buzz(); }}>
              {t('bus.my.asOf', { time: arrivals.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) })}
            </button>
          )}
        </>
      )}

      {(flash || cur) && (
        <div className="sw-foot">
          {flash && <div className="flash" role="status">✓ {flash}</div>}
          {cur && (
            <div className="sw-bar">
              <p><b><span>{cur.routeName}</span> {timeOf(cur)}</b><small className="ellipsis">{cur.routeDestName && t('bus.dir', { dir: stopLabel(cur.routeDestName) })}</small></p>
              <button type="button" className={rideNow ? 'sw-soft' : 'sw-cta'} aria-label={t('bus.my.alertLabel', { route: cur.routeName })}
                onClick={() => (me ? setKinds({ arrival: cur }) : requestLogin('alerts.login.why'))}>{t(curAlert?.active ? 'bus.my.on' : 'subway.sign.getAlert')}</button>
              {rideNow && <button type="button" className="sw-cta" aria-label={t('bus.my.rideLabel', { route: cur.routeName })} onClick={() => (me ? setRiding(cur) : requestLogin('bus.sign.rideLogin'))}>{t('bus.onBoard')}</button>}
            </div>
          )}
        </div>
      )}

      {menu === 'stop' && (
        <Sheet label={t('bus.sign.other')} onClose={() => setMenu(null)}>
          <h2>{t('bus.sign.other')}</h2>
          <button type="button" className="sw-find" onClick={() => goFromSheet(router, '/map?find=1')}><Search {...IC} size={18} /> {t('bus.sign.find')}</button>
          {geo.state === 'prompt' && <Item icon={MapPin} title={t('bus.my.allowLoc')} onClick={geo.ask} />}
          {favorites?.map(f => (
            <Item key={`${f.region}:${f.id}`} icon={Star} title={stopTitle(f)} on={!!sel && sameStop(f, sel)} onClick={() => choose(`${f.region}:${f.id}`)}
              sub={[f.alias || t('bus.my.fav'), f.mobile_no?.trim()].filter(Boolean).join(' · ')} />
          ))}
          {near?.map((s, i) => {
            const same = near.filter(o => o.name === s.name);
            const side = (s.toward ? t('bus.dir', { dir: stopToward(s)! }) : sideOf(s, same, t)) ?? s.mobile_no?.trim();
            return <Item key={`near:${s.region}:${s.id}`} icon={MapPin} title={stopTitle(s)} sub={[!i && t('bus.my.nearStop'), side, formatDist(s.dist)].filter(Boolean).join(' · ')}
              on={!!sel && sameStop(s, sel)} onClick={() => choose(i ? `near:${s.region}:${s.id}` : NEAR)} />;
          })}
          <Item icon={MapIcon} title={t('bus.sign.mapPick')} onClick={() => goFromSheet(router, '/map')} />
        </Sheet>
      )}
      {menu === 'more' && (
        <Sheet label={t('subway.sign.more')} fit onClose={() => setMenu(null)}>
          <h2>{sel ? stopTitle(sel) : t('bus.my.title')}</h2>
          {sel && <Item icon={Footprints} title={t('bus.sign.walk')} sub={sel.walkMin ? t(nearSel ? 'bus.my.walkAbout' : 'bus.my.walk', { n: sel.walkMin }) : t('bus.my.walkSet')} onClick={() => { setMenu(null); setWalkHere(); }} />}
          {sel && isFav && cur && <Item icon={Pin} title={t(sel.pinned === cur.routeId ? 'bus.sign.unpin' : 'bus.my.pin', { route: cur.routeName })} sub={t('bus.sign.pinSub')} onClick={() => { setMenu(null); togglePin(sel, cur.routeId); buzz(); }} />}
          {isFav && !nearMode && <Item icon={Pencil} title={t('subway.sign.alias')} sub={sel?.alias} onClick={() => { setMenu(null); setAlias(sel?.alias ?? ''); }} />}
          {sel && <Item icon={Megaphone} title={t('subway.sign.report')} onClick={() => { setMenu(null); openReport(null); }} />}
          <Item icon={TrainFront} title={t('bus.my.toSubway')} onClick={() => goFromSheet(router, '/subway')} />
        </Sheet>
      )}
      {cityOpen && city && <CitySheet city={city} bus onClose={() => setCityOpen(false)} />}
      {kinds && sel && (
        <AlertKindSheet label={t('bus.my.alertCta')} title={t('alerts.kind.title')}
          sub={kinds.arrival ? `${t('alerts.busNo', { n: kinds.arrival.routeName })} · ${favLabel(sel)}` : favLabel(sel)}
          options={[
            { key: 'arrival', icon: CalendarDays, title: t('alerts.kind.daily'), sub: t('alerts.kind.dailySub'), left: me?.left?.regular, choose: !kinds.arrival },
            { key: 'once', icon: Clock, title: t('alerts.kind.once'), sub: t('alerts.kind.onceSub'), left: me?.left?.once },
            { key: 'last', icon: Moon, title: t('alerts.kind.last'), sub: t('alerts.kind.lastSub'), left: me?.left?.busLast, choose: !kinds.arrival },
          ]}
          choices={live.map(a => ({ key: `${a.routeId}-${a.staOrder}`, title: a.routeName, sub: t('alerts.toward', { name: stopLabel(a.routeDestName) }),
            aside: a.predictTimeSec1 === null ? undefined : mins(t, left(a.predictTimeSec1)) }))}
          chooseTitle={t('alerts.kind.pickBus')}
          onPick={(k, c) => {
            const a = kinds.arrival ?? live.find(x => `${x.routeId}-${x.staOrder}` === c) ?? null;
            setKinds(null);
            if (k === 'once') setOnce({ arrival: kinds.arrival });
            else if (a) setForm({ arrival: a, kind: k as 'arrival' | 'last' });
          }}
          onClose={() => setKinds(null)} />
      )}
      {once && sel && arrivals.list && (
        <OnceSheet station={sel} arrivals={arrivals.list} initial={once.arrival} onClose={() => setOnce(null)}
          onSaved={m => { setOnce(null); setFlash(m); buzz(); reloadAlerts(); }} />
      )}
      {bus && sel && (
        <Sheet label={t('bus.whereTitle', { route: bus.routeName })} full onClose={() => setBus(null)}>
          <BusView target={{ routeId: String(bus.routeId), routeName: bus.routeName, dest: bus.routeDestName, stationId: sel.id, staOrder: bus.staOrder, plate: bus.plateNo1, region: sel.region, stopName: favLabel(sel) }}
            onAlert={me ? () => { setBus(null); setKinds({ arrival: bus }); } : undefined} />
        </Sheet>
      )}
      {riding && sel && (
        <BusRideSheet bus={{ routeId: String(riding.routeId), routeName: riding.routeName, stationId: sel.id, staOrder: riding.staOrder, plate: riding.plateNo1 }}
          onClose={() => setRiding(null)}
          onSaved={r => { setRide(r); setRiding(null); if (placeKey) rememberRide('bus', { place: placeKey, placeName: favLabel(sel), targetId: r.routeId, targetName: r.routeName }); setFlash(t('bus.my.rideSaved', { dest: stopLabel(r.destName) })); buzz(); }} />
      )}
      {report && sel && placeKey && (
        <ReportSheet place={placeKey} placeName={favLabel(sel)} mode="bus" targets={targets} target={report.target}
          onClose={() => setReport(null)} onSaved={() => { setReport(null); setFlash(t('bus.my.reportSent')); place.reload(true); }} />
      )}
      {writing && sel && placeKey && (
        <WriteSheet places={[{ key: placeKey, name: favLabel(sel), mode: 'bus' }, ...(my ?? []).filter(x => x.key !== placeKey)]} place={placeKey}
          onClose={() => setWriting(false)} onSaved={() => { setWriting(false); setFlash(t('bus.my.posted')); place.reload(true); }} />
      )}
      {walk && sel && <WalkSheet label={favLabel(sel)} initial={sel.walkMin ?? null} onSave={m => setWalkMin(sel, m)} onClose={() => setWalk(false)} />}
      {form && sel && (
        <Sheet label={t('bus.my.makeAlert')} full onClose={() => setForm(null)}>
          <AlertForm station={sel} arrival={form.arrival} kind={form.kind} onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); setFlash(t('bus.my.alertMade', { route: form.arrival.routeName })); buzz(); reloadAlerts(); }} />
        </Sheet>
      )}
    </div>
  );
}

/** Arrivals at one stop, refreshed while the page is visible. */
function useArrivals(stop: Station | null) {
  const [state, setState] = useState<{ list: Arrival[] | null; error: string | null; at: Date | null; left: LeftBus[] }>({ list: null, error: null, at: null, left: [] });
  const [tick, setTick] = useState(0); // bump = refresh now
  const region = stop?.region, id = stop?.id;
  useEffect(() => setState({ list: null, error: null, at: null, left: [] }), [region, id]); // a different stop starts from the skeleton
  useEffect(() => {
    if (!region || !id) return;
    let alive = true;
    const pace = lateOnce();
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/stations/${region}/${id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setState(s => ({ ...s, error: d?.error === 'quota' ? 'err.arrQuota' : 'bus.err.arrivals' })); return REFRESH_MS; }
      const list = [...d.arrivals].sort((a: Arrival, b: Arrival) => order(a) - order(b)), now = dataTime(Date.now(), d.age); // when it was true
      // a transition: React holds it while the screen is still sliding in (PageTransition.tsx), so the slide doesn't stutter
      startTransition(() => setState(s => ({ list, error: null, at: new Date(now), left: s.list && s.at ? busesJustLeft(s.left, s.list, s.at.getTime(), list, now) : s.left })));
      return pace(d.late, arrivalPollMs(list));
    });
    return () => { alive = false; stop(); };
  }, [region, id, tick]);
  return { ...state, refresh: () => setTick(t => t + 1) };
}
