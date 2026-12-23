'use client';
// The bus screen: the home sky with the stop, a road of the buses coming, and the cards hanging off it. Design: docs/design/bus-mockups.html (A)
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bell, Bus, CalendarDays, Clock, Footprints, MapPin, Megaphone, Moon, PenLine, Pencil, Search, Star } from 'lucide-react';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import Link from 'next/link';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { saveSeen } from '@/lib/seen.ts';
import { useFavorites, useLocalFavoriteCount, sameStop, renameFavorite, favLabel, togglePin, setWalkMin, toggleFavorite, type Favorite } from '@/lib/favorites.ts';
import { notify } from '@/lib/fav-store.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { saveMode } from '@/lib/mode.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { byDistance, distM, formatDist, sideOf, snapNear } from '@/lib/geo.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherText } from '@/lib/weather.ts';
import { sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopKo, stopLabel, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import type { Key, Tr } from '@/lib/i18n/index.ts';

const REFRESH_MS = 30_000; // same as the station sheet; only the selected stop is polled (daily API quota)
import { busesJustLeft, type LeftBus } from '@/lib/just-left.ts';
import { linkedStop, pickMyBus, pickStartStop, roadBuses, stopHref, watches, soonBuses, splitNoInfo, SOON_COUNT } from '@/lib/my-bus.ts';
import { chipsFor } from '@/lib/community.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import PlaceTicker, { usePlace } from './PlaceTicker.tsx';
import { CityChips, CitySheet, incidentTicks } from './CityInfo.tsx';
import { cityQuery, useCity } from '@/lib/use-city.ts';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import WriteSheet from './WriteSheet.tsx';
import { AfterRideAsk, rememberRide } from './RideAsk.tsx';
import { useMyPlaces } from '@/lib/community-client.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadAlerts, loadMe, statusOf, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import MyBusHero from './MyBusHero.tsx';
import WalkSheet from './WalkSheet.tsx';
import type { Station } from './StationSheet.tsx';
import AlertForm from './AlertForm.tsx';
import MyAlerts from './MyAlerts.tsx';
import LoadError from './LoadError.tsx';
import OnceSheet from './OnceSheet.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import Sheet from './Sheet.tsx';
import BusView from './BusView.tsx';
import BusRideSheet, { BusRideBanner, cancelBusRide, loadBusRide, type BusRide } from './BusRideSheet.tsx';
import LateRideButton from './LateRideButton.tsx';
import Tick from './Tick.tsx';

const SOON_SEC = 180;
const NEAR_COUNT = 5;
const WALK_MAX_M = 1500; // a stop looked up on the map from farther away: no walk time (walkMinFromDist stops at 30 min)
const NEAR = 'near'; // selKey of the "가까운 정류장" chip: the closest stop
const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const; // same line icons as the subway screen
const ROAD_MAX = 3; // stops drawn before mine on the road
const roadX = (n: number) => `${82 - (Math.min(n, ROAD_MAX + 0.4) / (ROAD_MAX + 0.4)) * 78}%`;

type NearStop = Station & { dist: number };

const mins = (t: Tr, sec: number) => (sec < 60 ? t('bus.soon') : t('bus.min', { n: Math.round(sec / 60) }));
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function MyBuses() {
  const t = useT();
  useStopNames();
  const favorites = useFavorites();
  const [selKey, setSelKey] = useState<string | null>(null);
  const [linked, setLinked] = useState<Station | null>(null); // the stop a stop sheet's bus row opened: any stop, not only a favorite or near
  const [tapped, setTapped] = useState<string | null>(null); // … and that bus (busKey), on top until another stop is picked
  // /buses?stop=gg:200000078 (a home favorite card, or lib/my-bus.ts stopHref): open that stop. Before the first paint: the screen slides in with its stop on it.
  useLayoutEffect(() => { const q = new URLSearchParams(location.search), s = q.get('stop'); if (s) setSelKey(s); setLinked(linkedStop(q)); setTapped(q.get('bus')); if (q.get('tab') === 'story') setTab('story'); }, []); // tab=story: home's 제보 line
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last' } | null>(null);
  const [once, setOnce] = useState<{ arrival: Arrival | null } | null>(null); // 한 번만 sheet, with the bus when one was tapped
  const [kinds, setKinds] = useState<{ arrival: Arrival | null } | null>(null); // 알림 받기: which kind (then which bus when null)
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [ride, setRide] = useState<BusRide | null | undefined>(undefined); // 하차 알림 in progress (undefined = not known yet)
  const [riding, setRiding] = useState<Arrival | null>(null); // 탔어요 → BusRideSheet
  const [tab, setTab] = useState<'soon' | 'all' | 'story'>('soon'); // remembered only while on this stop
  const [report, setReport] = useState<{ target: string | null } | null>(null); // 📣 제보 sheet
  const tabsRef = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false); // ✏️ 글쓰기 sheet
  const my = useMyPlaces(writing); // only for the write sheet
  const [flash, setFlash] = useState<string | null>(null);
  const [alias, setAlias] = useState<string | null>(null); // non-null = editing the selected stop's alias
  const [walk, setWalk] = useState(false);
  const [showNoInfo, setShowNoInfo] = useState(false);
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
  const now = useNow(10_000), left = (sec: number) => (arrivals.at ? secLeft(sec, arrivals.at.getTime(), now) : sec);
  useEffect(() => { if (sel) recordOpen(`bus:${sel.region}:${sel.id}`, kstNow(new Date())); }, [sel?.region, sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
  // only a stop I picked, not the one the screen opened by itself
  useEffect(() => { if (sel && selKey && selKey !== NEAR) saveSeen({ key: `stop:${sel.region}:${sel.id}`, kind: 'stop', name: sel.name, href: stopHref(sel) }); }, [sel?.region, sel?.id, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = sel && arrivals.list ? pickMyBus(arrivals.list, sel, watching, tapped) : null;
  // The hero's bus stays in the list too: its card keeps the alert status, ★ and 🌙 막차 the hero doesn't repeat.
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

  const alertFor = (a: Arrival) => sel && alerts.find(x => sameStop({ region: x.region, id: x.station_id }, sel) && watches(x, a.routeId) && x.kind !== 'last');
  // 탔어요 once the bus is at my stop or one away (the server finds which bus by plate, ±1 stop). Cards only when it's about to
  // arrive: at a busy stop most routes are "1정거장 전", and the button would replace 🌙 막차 on every card.
  const canRide = (a: Arrival) => !!me && a.locationNo1 !== null && a.locationNo1 <= 1 && a.predictTimeSec1 !== null;
  const rideOnCard = (a: Arrival) => canRide(a) && a.predictTimeSec1! < 60; // "곧 도착"
  const soon = arrivals.list?.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 < SOON_SEC);
  const choose = (k: string) => { setSelKey(k); setTapped(null); setShowNoInfo(false); setTab('soon'); };
  const openReport = (target: string | null) => (me === null ? requestLogin('login.why.report') : setReport({ target }));
  const openStory = () => { setTab('story'); setTimeout(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0); };
  const soonList = soonBuses(live, isFav ? sel?.pinned : undefined, new Set(alerts.filter(x => sel && sameStop({ region: x.region, id: x.station_id }, sel)).flatMap(x => [Number(x.route_id), ...(x.also_routes ?? []).map(r => r.routeId)])));
  const targets = [...new Map(live.map(a => [String(a.routeId), { id: String(a.routeId), name: a.routeName }])).values()];

  const weather = useWeather(sel);
  const city = useCity(cityQuery(sel));
  const [cityOpen, setCityOpen] = useState(false);
  const [scene, setScene] = useState<Scene | null>(null); // after mount: server and phone clocks differ
  useLayoutEffect(() => { const f = () => setScene(sceneAt(new Date())); f(); const t = setInterval(f, 60_000); return () => clearInterval(t); }, []);
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? skySvg(scene, wx) : ''), [scene, wx]);

  const card = (a: Arrival) => {
    const al = alertFor(a);
    const seats = a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? a.remainSeatCnt1 : null;
    return (
      <div className="bus-card" key={`${a.routeId}-${a.staOrder}`} role="button" tabIndex={0} aria-label={t('bus.whereLabel', { route: a.routeName })}
        onClick={e => { if (!(e.target as Element).closest('button, a')) setBus(a); }}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setBus(a); } }}>
        <div className="top">
          <div><span className="no">{a.routeName}</span><span className="dir">{t('bus.dir', { dir: stopLabel(a.routeDestName) })}</span></div>
          {al ? <span className={`pill${al.active ? ' on' : ''}`}>{t(al.once_on ? 'bus.my.once' : al.active ? 'bus.my.on' : 'bus.my.off')}</span>
            : me ? <button className="pill tap-pill ak-bell" onClick={() => setKinds({ arrival: a })} aria-label={t('bus.my.alertLabel', { route: a.routeName })}><Bell size={13} aria-hidden /> {t('bus.my.alertBtn')}</button>
            : me === null ? <a className="pill tap-pill ak-bell" href="/login?go=1"><Bell size={13} aria-hidden /> {t('bus.my.alertBtn')}</a> : null}
        </div>
        <div className="bottom">
          <div>
            <div className={`big${a.predictTimeSec1 !== null && left(a.predictTimeSec1) < SOON_SEC ? '' : ' later'}`}>
              {a.predictTimeSec1 === null ? t('bus.noInfo') : <Tick>{mins(t, left(a.predictTimeSec1))}</Tick>}
            </div>
            <div className="sub">
              {[a.locationNo1 !== null ? t('bus.stopsAway', { n: a.locationNo1 }) : null, a.predictTimeSec2 !== null ? t('bus.next', { time: mins(t, left(a.predictTimeSec2)) }) : null].filter(Boolean).join(' · ')}
              {chipsFor(groups, String(a.routeId), t).map(c => <span key={c.text} className={`rp-chip ${c.tone}`}>{c.text}</span>)}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="where">{t('bus.my.where')}</span>
            {seats !== null && <span className="pill">{t('bus.my.seats', { n: seats })}</span>}
            {sel && isFav && <button className="pill tap-pill pin" aria-pressed={sel.pinned === a.routeId} onClick={() => togglePin(sel, a.routeId)}
              aria-label={t('bus.my.pin', { route: a.routeName })}>★</button>}
            {rideOnCard(a) && <button className="pill tap-pill on" onClick={() => setRiding(a)} aria-label={t('bus.my.rideLabel', { route: a.routeName })}><Bus size={14} aria-hidden /> {t('bus.onBoard')}</button>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="page">
      <header className={`hh sub-sky${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {/* our own drawing (lib/sky-svg.ts): numbers only, no outside text */}
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="sub-nav">
          <Link href="/">{t('bus.my.backHome')}</Link>
          <Link href="/subway">{t('bus.my.toSubway')}</Link>
        </div>
        {sel && alias !== null ? (
          <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameFavorite(sel, alias); setAlias(null); }}>
            <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder={t('bus.my.aliasPh')}
              aria-label={t('bus.my.aliasLabel', { name: stopLabel(sel.name) })} enterKeyHint="done" />
            <button className="btn">{t('bus.save')}</button>
            <button type="button" className="btn ghost" onClick={() => setAlias(null)}>{t('bus.cancel')}</button>
          </form>
        ) : (
          <div className="sub-stn">
            <h1 className="ellipsis">{sel ? `${sel.alias ? `${sel.alias} · ` : ''}${stopTitle(sel)}` : t('bus.my.title')}</h1>
            {sel && <small>{[stopKo(sel), sel.mobile_no?.trim(), sel.toward && t('bus.dir', { dir: stopToward(sel)! })].filter(Boolean).join(' · ')}</small>}
          </div>
        )}
        {sel && (
          <div className="sub-meta">
            <button onClick={() => (isFav && !nearMode ? setWalk(true) : notify('bus.my.walkFavOnly'))}>
              <Footprints {...IC} /> {sel.walkMin ? t(nearSel ? 'bus.my.walkAbout' : 'bus.my.walk', { n: sel.walkMin }) : t('bus.my.walkSet')}
            </button>
            {weather && <span>{weatherText(weather, t)}<small>{t('bus.my.kma')}</small></span>}
            <CityChips city={city} bus onOpen={() => setCityOpen(true)} />
            {/* tap again = unsave; a removed favorite falls back to the start stop */}
            <button className={isFav ? 'on' : ''} aria-pressed={isFav}
              onClick={() => { if (isFav && !nearMode && key !== linkKey) setSelKey(null); toggleFavorite(sel); buzz(); }}><Star {...IC} />{t(isFav ? 'bus.my.faved' : 'bus.my.fav')}</button>
            {isFav && !nearMode && alias === null && <button onClick={() => setAlias(sel.alias ?? '')}><Pencil {...IC} /> {t('bus.my.alias')}</button>}
          </div>
        )}
        {sel && <PlaceTicker groups={place.groups} posts={place.posts} acc={incidentTicks(city, Date.now(), t)} onAcc={() => setCityOpen(true)} onOpen={openStory} onReport={() => openReport(null)} />}
        <div className="sub-pick" role="group" aria-label={t('bus.my.pickStop')}>
          <button aria-pressed={key === NEAR || nearOn === 0} onClick={() => choose(NEAR)}>
            <MapPin {...IC} />{t('bus.my.nearStop')}{near?.[0] && <small>{formatDist(near[0].dist)}</small>}
          </button>
          {onLink && nearOn < 0 && (near || (geo.state !== 'granted' && geo.state !== 'unknown')) && (
            <button aria-pressed>{stopTitle(linked)}{linked.toward && <small>{t('bus.dir', { dir: stopToward(linked)! })}</small>}</button>
          )}
          {nearMode && near?.slice(1).map((s, i) => {
            const k = `near:${s.region}:${s.id}`;
            const same = near.filter(o => o.name === s.name);
            const side = (same.length > 1 && s.toward ? t('bus.dir', { dir: stopToward(s)! }) : sideOf(s, same, t)) ?? s.mobile_no?.trim();
            return (
              <button key={k} aria-pressed={key === k || nearOn === i + 1} onClick={() => choose(k)}>
                {stopTitle(s)}<small>{side ? `${side} · ` : ''}{formatDist(s.dist)}</small>
              </button>
            );
          })}
          {favorites?.map(f => {
            const on = !nearMode && !!sel && sameStop(f, sel);
            return (
              <button key={`${f.region}:${f.id}`} aria-pressed={on} onClick={() => choose(`${f.region}:${f.id}`)}>
                <Star {...IC} />{favLabel(f)}
                {!f.alias && favorites.some(o => o !== f && o.name === f.name) && <small>{f.mobile_no?.trim()}</small>}
                {on && soon && <small>{t('bus.soon')}</small>}
              </button>
            );
          })}
          <Link href="/map?find=1"><Search {...IC} />{t('bus.my.findStop')}</Link>
        </div>
        {/* drawn empty while loading, so the header keeps its height when the buses land */}
        {sel && (arrivals.list ? !!live.length : !arrivals.error) && <BusRoad list={live} picked={pick?.arrival.routeId ?? null} name={favLabel(sel)} left={left} />}
      </header>

      <div className="sub-over">
        {meErr && <LoadError what={t('bus.my.errAlerts')} onRetry={loadMine} />}
        {me === null && localCount > 0 && (
          <div className="card nudge-band">
            <p>{t('bus.my.keepLocal', { n: localCount })}</p>
            <a className="btn block google" href="/login?go=1&next=/buses">{t('common.google')}</a>
          </div>
        )}

        {nearMode && !nearSel && (
          geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t('bus.my.allowLoc')}</button>
          : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton card-skel" />
          : <div className="card empty"><p>{t('bus.my.noLoc')}</p><Link className="btn" href="/map">{t('bus.my.findOnMap')}</Link></div>
        )}

        {sel && (
          <>
            {flash && <div className="flash" role="status">✓ {flash}</div>}
            {ride === null && <AfterRideAsk mode="bus" riding={false} />}
            {ride && <BusRideBanner ride={ride} onCancel={() => { cancelBusRide(); setRide(null); buzz(); }} />}
            {/* 방금 떠난 버스: got on, then opened the app as it pulled out */}
            {me && arrivals.left.filter(l => l.a.plateNo1 !== ride?.plate).map(({ a }) => (
              <LateRideButton key={a.routeId} icon={Bus} title={t('bus.my.lateTitle', { route: a.routeName })}
                sub={t('bus.my.lateSub', { plate: a.plateNo1!.slice(-4) })} onClick={() => setRiding(a)} />
            ))}
            {pick && arrivals.at && (
              <MyBusHero paid={limitPlan(me?.plan ?? 'free', plansOn()) === 'paid'} stop={sel} pick={pick} fetchedAt={arrivals.at} onOpen={() => setBus(pick.arrival)} onWalk={() => (isFav && !nearMode ? setWalk(true) : notify('bus.my.walkFavOnly'))}
                onAlert={me ? () => setKinds({ arrival: pick.arrival }) : undefined}
                onRide={canRide(pick.arrival) ? () => setRiding(pick.arrival) : undefined}
                reports={chipsFor(groups, String(pick.arrival.routeId), t)} onReport={() => openReport(String(pick.arrival.routeId))} />
            )}
            {!arrivals.list && !arrivals.error ? null /* with the buses, or their card would push it down */
              : me ? <button className="once-cta" onClick={() => setKinds({ arrival: null })} disabled={!arrivals.list?.length}><Bell size={18} aria-hidden /> {t('bus.my.alertCta')}</button>
              : me === null ? <a className="once-cta" href="/login?go=1"><Bell size={18} aria-hidden /> {t('bus.my.alertCta')}</a> : null}
            {arrivals.error && !arrivals.list && <p className="error">{t(arrivals.error as Key)}</p>}
            {arrivals.error && arrivals.at && staleLabel(arrivals.at.getTime(), Date.now(), t) && <p className="muted">{staleLabel(arrivals.at.getTime(), Date.now(), t)}</p>}
            {!arrivals.list && !arrivals.error && [0, 1].map(i => <div key={i} className="skeleton card-skel" />)}
            {arrivals.at && (
              <button className="refresh" onClick={() => { arrivals.refresh(); buzz(); }}>
                {t('bus.my.asOf', { time: arrivals.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) })}
              </button>
            )}
            {arrivals.list?.length === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>{t('bus.noBuses')}</p></div>}
            {!!arrivals.list?.length && (
              <div className="card bus-tabs" ref={tabsRef}>
                <div className="sub-tabs" role="tablist" aria-label={t('bus.my.list')}>
                  <button role="tab" aria-selected={tab === 'soon'} onClick={() => setTab('soon')}><b>{t('bus.my.tabSoon')}</b><span>{t('bus.my.count', { n: Math.min(SOON_COUNT, live.length) })}</span></button>
                  <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}><b>{t('bus.my.tabAll')}</b><span>{t('bus.my.count', { n: live.length + noInfo.length })}</span></button>
                  <button role="tab" aria-selected={tab === 'story'} onClick={() => setTab('story')}><b>{t('bus.my.stories')}</b><span>{groups.length + (place.posts?.length ?? 0) ? t('bus.my.news', { n: groups.length + (place.posts?.length ?? 0) }) : t('bus.my.leaveReport')}</span></button>
                </div>
              </div>
            )}
            {tab === 'soon' && soonList.map(card)}
            {tab === 'soon' && live.length + noInfo.length > soonList.length && (
              <button className="bus-rest" onClick={() => setTab('all')}>{t('bus.my.rest', { n: live.length + noInfo.length - soonList.length })}</button>
            )}
            {tab === 'all' && live.map(card)}
            {tab === 'all' && !!noInfo.length && (
              <button className="noinfo-toggle" aria-expanded={showNoInfo} onClick={() => setShowNoInfo(!showNoInfo)}>
                {t('bus.my.noInfoBuses', { n: noInfo.length })} {showNoInfo ? '⌃' : '⌄'}
              </button>
            )}
            {tab === 'all' && showNoInfo && noInfo.map(card)}
            {tab === 'story' && (
              <>
                <div className="rp-acts">
                  <button className="btn" onClick={() => openReport(pick ? String(pick.arrival.routeId) : null)}><Megaphone size={16} aria-hidden /> {t('bus.report')}</button>
                  <button className="btn ghost" onClick={() => (me === null ? requestLogin('login.why.post') : setWriting(true))}><PenLine size={16} aria-hidden /> {t('bus.my.write')}</button>
                </div>
                <div className="section-title"><span>{t('bus.my.nowHour')}</span></div>
                {place.groups ? <ReportList groups={groups} targets={targets} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
                <div className="section-title"><span>{t('bus.my.stories')}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span><a href="/town">{t('bus.my.townTab')}</a></div>
                {place.posts ? <PostList posts={place.posts} showPlace={false} /> : <div className="skeleton card-skel" />}
              </>
            )}
          </>
        )}
      </div>

      <MyAlerts me={me} alerts={alerts} />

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

/** The road across the sky: my stop on the right, buses coming from the left by stops away; the hero's route lit. */
function BusRoad({ list, picked, name, left }: { list: Arrival[]; picked: number | null; name: string; left: (sec: number) => number }) {
  const t = useT();
  return (
    <div className="bus-road" aria-hidden="true">
      <i className="bar" />
      <i className="flow" />{/* which way the buses run: a light sliding toward my stop, then a chevron past it */}
      <i className="dir" style={{ left: '88%' }} />
      {Array.from({ length: ROAD_MAX }, (_, i) => <i key={i} className="st" style={{ left: roadX(i + 1) }} />)}
      <i className="st" style={{ left: '94%' }} />
      <i className="st me" style={{ left: roadX(0) }} />
      <span className="nm me" style={{ left: roadX(0) }}>{name}</span>
      {roadBuses(list, ROAD_MAX, picked).map(({ a, n, more }) => (
        <span key={`${a.routeId}-${a.staOrder}`} className={`bus${a.routeId === picked ? '' : ' off'}`} style={{ left: roadX(Math.max(0, n - 0.25)) }}>
          <b><Tick>{mins(t, left(a.predictTimeSec1!))}</Tick></b>
          <i>{a.routeName}{more ? ` +${more}` : ''}</i>
        </span>
      ))}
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
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/stations/${region}/${id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setState(s => ({ ...s, error: d?.error === 'quota' ? 'err.arrQuota' : 'bus.err.arrivals' })); return REFRESH_MS; }
      const list = [...d.arrivals].sort((a: Arrival, b: Arrival) => order(a) - order(b)), now = dataTime(Date.now(), d.age); // when it was true
      // a transition: React holds it while the screen is still sliding in (PageTransition.tsx), so the slide doesn't stutter
      startTransition(() => setState(s => ({ list, error: null, at: new Date(now), left: s.list && s.at ? busesJustLeft(s.left, s.list, s.at.getTime(), list, now) : s.left })));
      return arrivalPollMs(list);
    });
    return () => { alive = false; stop(); };
  }, [region, id, tick]);
  return { ...state, refresh: () => setTick(t => t + 1) };
}
