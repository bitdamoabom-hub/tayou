'use client';
// Home: the sky header and its "지금 나가면" card (favorite or nearest bus/train, 버스·지하철 switch), then favorites, the "지금" card
// (notice / last train), 버스 and 지하철 with a one-line live preview, then 내 알림 — or, logged out, what tayou does.
import { useEffect, useRef, useState } from 'react';
import { KEEP_STALE_MS } from '@/lib/stale.ts';
import Link from 'next/link';
import { DEFAULT_STOPS, kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel } from '@/lib/subway-favorites.ts';
import { pickMyBus, pickStartStop } from '@/lib/my-bus.ts';
import { nowKind } from '@/lib/home-now.ts';
import { clockText, minutesUntil } from '@/lib/subway-tt.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, statusOf, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { dataTime } from '@/lib/eta.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { previewSource } from '@/lib/nearby.ts';
import { byDistance, distM, formatDist, snapNear } from '@/lib/geo.ts';
import { pickScene, readHome, readUse, saveHome, sceneMark, SCENE_KEY, type HomePlace, type Scene, type Use } from '@/lib/prefs.ts';
import { secondsLeft, type SubwayDirection, type SubwayLine, type SubwayStation } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { track } from '@/lib/track.ts';

import { HERO_MODE_KEY, heroPick, parseMode, type HeroMode } from '@/lib/home-hero.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import { isHoliday } from '@/lib/holidays.ts';
import { activeRoutine, nextRoutine, routineLabel, suggestRoutine, transferStage, ROUTINE_LOG_KEY, ROUTINE_NO_KEY, XFER_KEY, type Routine } from '@/lib/routine.ts';
import { useWeather } from '@/lib/use-weather.ts';
import type { Station } from './StationSheet.tsx';
import MyAlerts from './MyAlerts.tsx';
import FavRow from './FavRow.tsx';
import FavEditSheet from './FavEditSheet.tsx';
import HomeIntro from './HomeIntro.tsx';
import LoadError from './LoadError.tsx';
import { NowLast, NowNotice, type NoticeNow } from './HomeNow.tsx';
import HomeHero, { HeroVerdict, type HeroItem } from './HomeHero.tsx';
import HomeRideCard from './HomeRideCard.tsx';
import HomeCommute from './HomeCommute.tsx';
import HomeOut from './HomeOut.tsx';
import HomeGoHome from './HomeGoHome.tsx';
import HomePlaceSearch from './HomePlaceSearch.tsx';
import Sheet from './Sheet.tsx';
import SubwayAlertSheet from './SubwayAlertSheet.tsx';
import { usePush } from './usePush.ts';
import { usePlace } from './PlaceTicker.tsx';
import { useCity } from '@/lib/use-city.ts';
import { accName, clearText } from '@/lib/city.ts';
import { MyRoadNews } from './MyRoadNews.tsx';
import { agoText, KINDS, myPlaces, reportShort } from '@/lib/community.ts';
import { minText } from './MyBusHero.tsx';
import { hm } from './HomeNow.tsx';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { Bell, Bus, Check, MapPin, Megaphone, Search, TrainFront, TriangleAlert, Zap } from 'lucide-react';

const REFRESH_MS = 30_000;
const NUDGE_NO_KEY = 'tayou.commuteNudgeNo'; // "괜찮아요" on the 출퇴근 등록 card

/** Polls a JSON url while the page is visible; null url = nothing to show. */
function useLive<T>(url: string | null, pick: (d: any) => T | null, every: (d: any) => number = () => REFRESH_MS): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  const okAt = useRef(0);
  useEffect(() => {
    setV(undefined);
    if (!url) return;
    return pollVisible(async () => {
      const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (d) okAt.current = Date.now();
      setV(p => (d ? pick(d) : p != null && Date.now() - okAt.current < KEEP_STALE_MS ? p : null)); // a failed refresh keeps the last value a while
      return d ? every(d) : REFRESH_MS;
    });
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- pick is a pure mapper
  return v;
}

export default function HomePicker() {
  const t = useT();
  useStopNames();
  const lang = useLang();
  const mins = (sec: number) => minText(sec, t);
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [editFavs, setEditFavs] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[]>([]);
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [suggest, setSuggest] = useState<ReturnType<typeof suggestRoutine>>(null);
  const geo = useGeo();
  const busFavs = useFavorites();
  const subFavs = useSubwayFavorites();
  const [nearStop, setNearStop] = useState<(Station & { dist: number }) | null | undefined>(undefined);
  const [nearStation, setNearStation] = useState<SubwayStation | null | undefined>(undefined);
  const [mode, setMode] = useState<HeroMode>('auto');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickDone, setQuickDone] = useState<string | null>(null);
  const [subAlertForm, setSubAlertForm] = useState<{ name: string; line: SubwayLine; dir: SubwayDirection; walkMin: number | null } | null>(null);
  const push = usePush();
  useEffect(() => { try { setMode(parseMode(localStorage.getItem(HERO_MODE_KEY))); } catch {} }, []);
  const chooseMode = (m: HeroMode) => { setMode(m); try { localStorage.setItem(HERO_MODE_KEY, m); } catch {} };

  const [loadErr, setLoadErr] = useState(false); // login or my alerts failed: say so (not "logged out" / "no alerts"), arrivals still show
  const loadMine = () => {
    setLoadErr(false);
    loadMe().then(async u => {
      setMe(u);
      if (!u) return;
      fetch('/api/routines').then(r => (r.ok ? r.json() : { routines: [] })).then(d => setRoutines(d.routines), () => setRoutines([]));
      const [b, s] = await Promise.all([loadAlerts(), loadSubwayAlerts()]);
      setAlerts(b); setSubAlerts(s);
    }).catch(() => setLoadErr(true));
  };
  useEffect(loadMine, []);
  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p); // shared CDN cache; re-sorted by the real position
    fetch(`/api/stations?near=${q.lng},${q.lat}&r=1000`).then(r => r.json())
      .then(d => setNearStop(byDistance(p, (d.stations ?? []) as Station[])[0] ?? null), () => setNearStop(null));
    fetch(`/api/subway/stations?near=${q.lng},${q.lat}`).then(r => r.json())
      .then(d => setNearStation(byDistance(p, (d.stations ?? []) as SubwayStation[])[0] ?? null), () => setNearStation(null));
  }, [geo.pos]);

  const loggedIn = !!me;
  const meWait = me === undefined && !loadErr; // login unknown after a failure: show what's nearby meanwhile
  const busSrc = meWait || busFavs === null ? 'wait' : previewSource({ loggedIn, favCount: busFavs.length, geo: geo.state });
  const subSrc = meWait || subFavs === null ? 'wait' : previewSource({ loggedIn, favCount: subFavs.length, geo: geo.state });

  // 지금 상황 (docs/tayou-ux-redesign-plan.md §4): 출근·퇴근 while a routine is in effect (HomeCommute), 집으로 at night / weekends away
  // from 내 집 (HomeGoHome), else 외출 (the stops near here in place of the card, HomeOut). A chip picked holds for today (lib/prefs.ts sceneMark).
  const now = kstNow(new Date());
  const active = activeRoutine(routines ?? [], now, isHoliday(now.date));
  const later = nextRoutine(routines ?? [], now, isHoliday(now.date));
  const [scenePicked, setScenePicked] = useState<string | null>(null);
  const [home, setHome] = useState<HomePlace | null>(null);
  const [use, setUse] = useState<Use | null>(null);
  const [homeSheet, setHomeSheet] = useState(false);
  const [nudgeNo, setNudgeNo] = useState(true);
  const [outEmpty, setOutEmpty] = useState(false); // no stops near here: the usual card
  useEffect(() => {
    try { setScenePicked(localStorage.getItem(SCENE_KEY)); setNudgeNo(localStorage.getItem(NUDGE_NO_KEY) === '1'); } catch { /* private mode */ }
    setHome(readHome()); setUse(readUse());
  }, []);
  const scene = pickScene({ picked: scenePicked, today: now.date, routineId: active?.id ?? null, homeDist: home && geo.pos ? distM(geo.pos, home) : null,
    clock: now.time.slice(0, 5), weekend: now.dayBit >= 32 || isHoliday(now.date) });
  const routine = scene === 'commute' ? active : null;
  const chooseScene = (s: Scene) => {
    if (s === 'home' && !home) return setHomeSheet(true);
    const v = s === 'commute' ? null : sceneMark(s, now.date, active?.id ?? null);
    setScenePicked(v);
    try { if (v) localStorage.setItem(SCENE_KEY, v); else localStorage.removeItem(SCENE_KEY); } catch { /* private mode */ }
  };
  const pickHome = (p: HomePlace) => {
    saveHome(p); setHome(p); setHomeSheet(false);
    notify(t('home.home.saved', { name: p.name }));
    const v = sceneMark('home', now.date, active?.id ?? null);
    setScenePicked(v);
    try { localStorage.setItem(SCENE_KEY, v); } catch { /* private mode */ }
  };
  // 환승 단계: after 탔어요 on the routine's first ride (lib/routine.ts markTransfer), the header shows where I change to.
  const [xferMark, setXferMark] = useState<{ off?: unknown; at?: unknown } | null>(null);
  useEffect(() => { try { setXferMark(JSON.parse(localStorage.getItem(XFER_KEY) ?? 'null')); } catch { /* private mode */ } }, []);
  const xfer = transferStage(routine, xferMark, Date.now()), xn = xfer?.next;
  const xBus: Favorite | undefined = xn?.kind === 'bus' ? { region: xn.region, id: xn.stationId, name: xn.stationName, mobile_no: null,
    lng: xfer!.off.lng, lat: xfer!.off.lat, pinned: Number(xn.routeId), walkMin: xfer!.walk } : undefined; // off's place: close enough for weather
  const xSub: SubwayStation | undefined = xn?.kind === 'subway' ? { name: xn.name, lines: [xn.lineId], realtime: true, lng: xfer!.off.lng, lat: xfer!.off.lat } : undefined;
  const rBus = xfer ? xBus : routine?.kind === 'bus' ? busFavs?.find(f => `${f.region}:${f.id}` === routine.target) : undefined;
  const rSub = xfer ? xSub : routine?.kind === 'subway' ? subFavs?.find(f => f.name === routine.target) : undefined;
  // "평일 8시쯤 자주 보시네요": from this device's open log (lib/routine.ts recordOpen), favorites only, once per place.
  useEffect(() => {
    // Only before the first commute set; the button opens the 알림 tab, where sets are made.
    if (!me || !busFavs || !subFavs || !routines || routines.length) return setSuggest(null);
    try {
      const fav = new Set([...busFavs.map(f => `bus:${f.region}:${f.id}`), ...subFavs.map(s => `subway:${s.name}`)]);
      const log = JSON.parse(localStorage.getItem(ROUTINE_LOG_KEY) ?? '[]'), no = JSON.parse(localStorage.getItem(ROUTINE_NO_KEY) ?? '[]');
      setSuggest(suggestRoutine((Array.isArray(log) ? log : []).filter(e => fav.has(e?.key)), kstNow(new Date()).date,
        [...(Array.isArray(no) ? no : []), ...routines.map(r => `${r.kind}:${r.target}`)]));
    } catch { setSuggest(null); }
  }, [me, busFavs, subFavs, routines]);
  const sayNo = (key: string) => {
    try { localStorage.setItem(ROUTINE_NO_KEY, JSON.stringify([...JSON.parse(localStorage.getItem(ROUTINE_NO_KEY) ?? '[]'), key])); } catch { /* private mode */ }
    setSuggest(null);
  };
  const suggestName = suggest && (suggest.key.startsWith('bus:')
    ? (f => f && favLabel(f))(busFavs?.find(f => `bus:${f.region}:${f.id}` === suggest.key))
    : (f => f && subwayFavLabel(f))(subFavs?.find(f => `subway:${f.name}` === suggest.key)));
  const watching = me ? alerts.filter(a => statusOf(a, me.pausedUntil) === 'watching') : [];
  const startKey = busFavs?.length ? pickStartStop(busFavs, watching) : null;
  const busStop: (Favorite & { dist?: number }) | null | undefined = xBus ?? (busSrc === 'favorite'
    ? rBus ?? busFavs!.find(f => `${f.region}:${f.id}` === startKey) ?? busFavs![0]
    : busSrc === 'nearby' ? nearStop : null);
  const station = xSub ?? (subSrc === 'favorite' ? rSub ?? subFavs![0] : subSrc === 'nearby' ? nearStation : null);

  const outOn = scene === 'out' && use?.out !== false && !outEmpty; // HomeOut in place of the card: it asks for its own stop, this one shows nowhere
  const busLive = useLive(busStop && !outOn ? `/api/stations/${busStop.region}/${busStop.id}/arrivals` : null, d => ({ list: d.arrivals as Arrival[], at: new Date(dataTime(Date.now(), d.age)) }), d => arrivalPollMs(d.arrivals));
  const soonest = busLive?.list.filter(x => x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!)[0];
  const bus = busLive === undefined ? undefined : busLive === null ? null : soonest ? `${soonest.routeName} ${mins(soonest.predictTimeSec1!)}` : t('home.pick.noBus');
  // Trains at my station, soonest first: the header (and its next two), and (nearest station only) the preview line.
  const trainLive = useLive(station ? `/api/subway/arrivals?name=${encodeURIComponent(station.name)}` : null, d => {
    const now = Date.now();
    const all: { sec: number; at: number; l: SubwayLine; dir: SubwayDirection; heading: string; t: SubwayLine['directions'][number]['trains'][number] }[] = [];
    for (const l of (d.lines ?? []) as SubwayLine[]) for (const dir of l.directions) for (const t of dir.trains) {
      const s = secondsLeft(t, now);
      if (s.sec !== null && !s.stale) all.push({ sec: s.sec, at: now, l, dir, heading: dir.heading, t });
    }
    all.sort((a, b) => a.sec - b.sec);
    return { best: all[0] ?? null, all };
  });
  const train = trainLive === undefined ? undefined : trainLive === null ? null
    : trainLive.best ? `${trainLive.best.l.name} · ${t('home.toward', { dest: trainLive.best.heading })} ${mins(trainLive.best.sec)}` : t('home.pick.noTrain');

  // "지금": a 지연·무정차 notice on my station's lines → tonight's last train (from a 막차 alert) → my bus. Spec: 2026-11-15-home-now-design.md.
  const myStation = subSrc === 'favorite' ? rSub ?? subFavs![0] : null;
  const notice = useLive(myStation ? `/api/subway/notices?name=${encodeURIComponent(myStation.name)}` : null,
    d => ((d.notices ?? []) as NoticeNow[]).sort((x, y) => Number(y.here) - Number(x.here))[0] ?? null);
  const clock = now.time;
  const lastAlert = subAlerts.find(a => a.kind === 'last' && a.active);
  const night = clock >= '21:00' || clock < '02:00'; // shortcut: fixed window; trains past 02:00 never show, fine for Seoul
  const last = useLive(lastAlert && night ? `/api/subway/last?name=${encodeURIComponent(lastAlert.name)}&line=${lastAlert.line_id}&updn=${encodeURIComponent(lastAlert.updn)}` : null,
    d => (d.last ? (d.last.time as string) : null));
  const lastMin = last ? minutesUntil(last, clock) : null;
  const pick = (busSrc === 'favorite' || xBus) && busStop && busLive ? pickMyBus(busLive.list, busStop, watching) : null;
  const kind = me ? nowKind({ notice, lastMin, bus: false }) : null; // my bus is in the header now
  const nowCard = kind === 'notice' ? <NowNotice station={myStation!.name} notice={notice!} />
    : kind === 'last' ? <NowLast last={{ name: lastAlert!.name, lineId: lastAlert!.line_id, heading: lastAlert!.heading, time: last!, minutes: lastMin!,
      walkMin: subFavs?.find(f => f.name === lastAlert!.name)?.walkMin ?? null }} />
    : null;

  const preview = (src: string, label: string | null | undefined, live: string | null | undefined, href: string, what: 'Stop' | 'Station') => {
    if (src === 'ask') return <button className="pick-ask" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t(`home.pick.ask${what}`)}</button>;
    if (src === 'search') return null; // the header already says location is off and offers both searches
    if (src === 'wait' || label === undefined || (label && live === undefined)) return <div className="skeleton pick-skel" />;
    if (!label) return <Link className="pick-line muted" href={href}>{t(`home.pick.none${what}`)}</Link>;
    return <Link className="pick-line" href={href}><span>{label}</span><b>{live ?? t('home.pick.loadFail')}</b></Link>;
  };

  // Header: the bus (routine's own route → alert → ★ pinned → soonest at a favorite; soonest nearby) or the train, per the switch.
  const byRoutine = rBus ? 'bus' : rSub ? 'subway' : null; // the routine in effect wins over the 버스·지하철 switch
  const routineArr = byRoutine === 'bus' && !xfer && routine?.routeId
    ? busLive?.list.find(x => String(x.routeId) === routine.routeId && x.predictTimeSec1 !== null) : undefined;
  const heroBus = busStop && busLive ? routineArr ?? pick?.arrival ?? soonest ?? null : null;
  const busItem: HeroItem | null | undefined = !busStop ? (busStop === undefined || busSrc === 'wait' ? undefined : null)
    : busLive === undefined ? undefined : !heroBus ? null : {
      kind: 'bus', sec: heroBus.predictTimeSec1, at: busLive!.at.getTime(), stops: heroBus.locationNo1,
      place: favLabel(busStop), badge: heroBus.routeName, color: '', href: xn?.kind === 'bus'
        ? `/bus?${new URLSearchParams({ route: xn.routeId, name: xn.routeName, s: xn.stationId, rg: xn.region })}` : busSrc === 'nearby' ? '/buses?stop=near' : `/buses?stop=${busStop.region}:${busStop.id}`, // nearby: same query as /buses, so its nearest
      left: [heroBus.locationNo1 !== null ? t('home.stopsAway', { n: heroBus.locationNo1 }) : t('home.toward', { dest: stopLabel(heroBus.routeDestName) }),
        heroBus.remainSeatCnt1 !== null && heroBus.remainSeatCnt1 >= 0 ? t('home.seats', { n: heroBus.remainSeatCnt1 }) : null].filter(Boolean).join(' · '),
      next: busLive!.list.filter(x => x !== heroBus && x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!).slice(0, 2)
        .map(x => ({ key: `${x.routeId}`, badge: x.routeName, color: '', t: mins(x.predictTimeSec1!), s: x.locationNo1 !== null ? t('home.stopsAway', { n: x.locationNo1 }) : '' })),
    };
  // changing to a train: only its line and way
  const trains = xn?.kind === 'subway' ? trainLive?.all.filter(x => x.l.id === xn.lineId && x.heading === xn.heading) : trainLive?.all;
  const tb = trains?.[0];
  const subItem: HeroItem | null | undefined = !station ? (station === undefined || subSrc === 'wait' ? undefined : null)
    : trainLive === undefined ? undefined : !tb ? null : {
      kind: 'subway', sec: tb.sec, at: tb.at, stops: tb.t.arriving ? 0 : tb.t.stops,
      place: `${stationLabel(station.name, lang)} ${t('home.toward', { dest: stationName(tb.heading, lang) })}`, badge: tb.l.name, color: tb.l.color,
      href: `/subway?station=${encodeURIComponent(station.name)}`, left: tb.t.now ? `${tb.t.now} · ${t('home.bound', { dest: tb.t.dest })}` : t('home.bound', { dest: tb.t.dest }),
      next: trains!.slice(1, 3).map(x => ({ key: `${x.l.id}|${x.t.no}|${x.heading}`, badge: x.l.name, color: x.l.color, t: mins(x.sec), s: t('home.toward', { dest: x.heading }) })),
    };
  const hero = heroPick(byRoutine ?? mode, busItem, subItem);
  // 길 위 제보 for the hero bus's route at this stop (the same CDN-cached place read as the stop screen)
  const place = usePlace(hero?.kind === 'bus' && busStop ? `bus_stop:${busStop.region}:${busStop.id}` : null);
  const heroReport = heroBus ? (place.groups ?? []).find(g => g.targetId === String(heroBus.routeId)) : undefined;
  const weather = useWeather(hero?.kind === 'subway' ? station : busStop ?? station); // the shown place's grid cell
  // 서울시 돌발정보 on the hero bus's way (10 stops before mine, 300 m) or near my stop (500 m); spec 2026-11-25-seoul-citydata-design.md §3-4
  const city = useCity(hero?.kind === 'bus' && busStop && heroBus
    ? `bus=${busStop.region}:${busStop.id}&route=${heroBus.routeId}&seq=${heroBus.staOrder}` : null);
  const way = city?.onTheWay[0], nearAcc = city?.near[0];
  const heroEmpty = busSrc === 'ask' || subSrc === 'ask'
    ? <button className="hh-ask" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t('home.pick.ask')}</button>
    : busSrc === 'search' && subSrc === 'search' ? (
      <div className="hh-off">
        <span>{t('home.pick.locOff')}</span>
        <p>{t('home.pick.byName')}</p>
        <div className="hh-off-btns">
          <Link className="btn" href="/map?find=1"><Bus size={16} aria-hidden /> {t('home.pick.findStop')}</Link>
          <Link className="btn ghost" href="/subway"><TrainFront size={16} aria-hidden /> {t('home.pick.findStation')}</Link>
        </div>
      </div>
    )
    // null live = refreshes failed for over KEEP_STALE_MS (useLive keeps trying every 30 s)
    : (busStop && busLive === null) || (station && trainLive === null)
      ? <span>{t('home.pick.retrying')}</span>
      : <span>{t('home.pick.noneComing')}</span>;

  const busSub = me ? t('home.pick.busSub', { f: busFavs?.length ?? 0, a: alerts.length }) : t('home.pick.nearStops');
  const subSub = subSrc === 'favorite' ? t('home.pick.favs', { n: subFavs!.length })
    : nearStation ? t('home.pick.nearStation', { name: stopLabel(nearStation.name), dist: formatDist(nearStation.dist ?? 0) }) : t('home.pick.nearStations');

  const heroBusKey = hero?.kind === 'bus' && busStop && heroBus ? `${busStop.region}:${busStop.id}:${heroBus.routeId}` : null;
  const heroBusWatching = !!heroBusKey && (quickDone === heroBusKey || watching.some(a => `${a.region}:${a.station_id}:${a.route_id}` === heroBusKey));

  async function quickHeroBusAlert() {
    if (!busStop || !heroBus || quickBusy) return;
    if (!me) return requestLogin(t('alerts.login.why'));
    setQuickBusy(true);
    if (push.state === 'off') await push.enable();
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        once: true, region: busStop.region, stationId: busStop.id, stationName: busStop.name,
        routeId: heroBus.routeId, routeName: heroBus.routeName, staOrder: heroBus.staOrder, threshold: DEFAULT_STOPS,
      }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setQuickBusy(false);
    if (r?.ok) {
      track('alert_create', { mode: 'bus', kind: 'once', from: 'home' });
      buzz();
      setQuickDone(heroBusKey);
      notify(t('alerts.once.savedStops', { name: heroBus.routeName, n: DEFAULT_STOPS, time: d?.endTime ?? '' }));
      loadAlerts().then(setAlerts).catch(() => {});
      return;
    }
    if (r?.status === 401) return requestLogin(t('alerts.login.why'));
    notify(d?.error ?? t('alerts.err.createRetry'));
  }

  function quickHeroSubwayAlert() {
    if (!station || !tb) return;
    if (!me) return requestLogin(t('alerts.login.why'));
    const walkMin = subFavs?.find(f => f.name === station.name)?.walkMin ?? null;
    setSubAlertForm({ name: station.name, line: tb.l, dir: tb.dir, walkMin });
  }

  const heroCanQuickBus = !!heroBus && canQuickOnceBus(heroBus.locationNo1, heroBus.predictTimeSec1);
  const heroAction = hero?.kind === 'bus' && busStop && heroBus && (heroBusWatching || heroCanQuickBus) ? (
    <button type="button" className={`hh-qalert${heroBusWatching ? ' on' : ''}`} disabled={quickBusy || heroBusWatching} onClick={quickHeroBusAlert}>
      {heroBusWatching ? <><Check size={14} aria-hidden /> {t('home.pick.alertOn')}</>
        : <><Zap size={14} aria-hidden /> {t('home.pick.quickBusAlert', { n: DEFAULT_STOPS })}</>}
    </button>
  ) : hero?.kind === 'subway' && station && tb && !tb.l.noAlerts ? (
    <button type="button" className="hh-qalert" onClick={quickHeroSubwayAlert}>
      <Bell size={14} aria-hidden /> {t('home.pick.quickSubAlert')}
    </button>
  ) : null;

  const paid = limitPlan(me?.plan ?? 'free', plansOn()) === 'paid';
  const chips = (
    <div className="hh-modes" role="group" aria-label={t('home.mode.label')}>
      {active && <button type="button" aria-pressed={scene === 'commute'} onClick={() => chooseScene('commute')}>{routineLabel(active.label, t)}</button>}
      <button type="button" aria-pressed={scene === 'out'} onClick={() => chooseScene('out')}>{t('home.mode.out')}</button>
      <button type="button" aria-pressed={scene === 'home'} onClick={() => chooseScene('home')}>{t('home.mode.home')}</button>
    </div>
  );
  const goHome = scene === 'home' && home ? (geo.pos ? <HomeGoHome from={geo.pos} home={home} onChange={() => setHomeSheet(true)} />
    : <div className="cmt gh"><p className="cmt-walk">{t('home.go.noPos')}</p><div className="cmt-act"><button type="button" className="hh-qalert" onClick={geo.ask}><MapPin size={14} aria-hidden /> {t('home.pick.ask')}</button></div></div>) : undefined;
  const commute = goHome ?? (byRoutine && routine && hero ? (
    <HomeCommute item={hero} title={routineLabel(routine.label, t)} until={t('home.commute.until', { end: routine.endTime })}
      bus={hero.kind === 'bus' && heroBus ? { a: heroBus, at: busLive!.at,
        walkMin: (busStop as Favorite).walkMin ?? (pick?.arrival === heroBus ? pick.alert?.lead_min ?? null : null) } : null}
      paid={paid} weather={weather}
      missed={hero.kind === 'bus' && heroBus?.predictTimeSec2 != null ? t('home.bus.ifMissed', { t: mins(heroBus.predictTimeSec2) }) : null}
      later={later ? t('home.commute.next', { time: later.startTime, label: routineLabel(later.label, t) }) : null}
      action={heroAction} />
  ) : undefined);
  const nudge = me && routines?.length === 0 && !suggest && !nudgeNo;
  const out = outOn ? <HomeOut pos={geo.pos} geo={geo} onEmpty={() => setOutEmpty(true)} /> : undefined;

  return (
    <div className="page">
      <HomeHero item={hero} mode={mode} onMode={chooseMode} showSwitch={!!busStop && !!station} empty={heroEmpty} weather={weather} lastSoon={lastMin !== null} action={heroAction}
        chips={chips} commute={commute} out={out}
        sub={byRoutine && routine ? (xfer ? t('home.pick.routineXfer', { label: routineLabel(routine.label, t), off: stopLabel(xfer.off.name), n: xfer.walk })
          : t('home.pick.routine', { label: routineLabel(routine.label, t), start: routine.startTime, end: routine.endTime }))
          : lastMin !== null ? t('home.pick.last', { clock: clockText(last!), left: hm(lastMin, t) }) : undefined}>
        {hero?.kind === 'bus' && pick && heroBus === pick.arrival && (
          <HeroVerdict paid={paid} weather={weather} a={pick.arrival} walkMin={(busStop as Favorite).walkMin ?? pick.alert?.lead_min ?? null} at={busLive!.at} />
        )}
        {hero?.kind === 'bus' && (way || nearAcc) && (
          <div className="cm-hint warn" role="status">
            <TriangleAlert size={15} aria-hidden />
            <span>{way ? <><b>{t('home.pick.accWay', { acc: accName(way.type, t) })}</b> · {t('home.pick.mayBeLate')}</>
              : <><b>{t('home.pick.accNear', { acc: accName(nearAcc!.type, t) })}</b>{clearText(nearAcc!, Date.now(), t) && ` · ${clearText(nearAcc!, Date.now(), t)}`}</>}</span>
          </div>
        )}
        {heroReport && KINDS[heroReport.kind] && (
          <Link className={`cm-hint ${KINDS[heroReport.kind].tone}`} href={`${hero!.href}${hero!.href.includes('?') ? '&' : '?'}tab=story`}>
            <Megaphone size={15} aria-hidden /><span><b>{t('home.pick.reports', { kind: reportShort(heroReport.kind, t), n: heroReport.count })}</b> · {heroReport.targetName} · {agoText(Date.parse(heroReport.at), Date.now(), t)}</span>
          </Link>
        )}
      </HomeHero>
      <div className="hh-over">
      {loggedIn && <HomeRideCard loggedIn={loggedIn} />}
      {!out && <Link className="card rp-home" href="/map?go=1"><Search size={18} aria-hidden /><span>{t('route.homeAsk')}</span></Link>}
      {me && <FavRow bus={busFavs ?? []} subway={subFavs ?? []} onEdit={() => setEditFavs(true)} />}
      {me && busFavs && subFavs && <MyRoadNews places={myPlaces(busFavs, subFavs, alerts, subAlerts)} />}
      {nowCard}
      {suggest && suggestName && (
        <div className="card rt-suggest" role="status">
          <p><b>{suggestName}</b> · {t('home.pick.suggest', { h: Number(suggest.startTime.slice(0, 2)) + 1 })}<br />
            <span className="muted">{t('home.pick.suggestWhy')}</span></p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => sayNo(suggest.key)} style={{ flex: 1 }}>{t('home.pick.no')}</button>
            <a className="btn" href="/alerts" onClick={() => sayNo(suggest.key)} style={{ flex: 2 }}>{t('home.pick.makeRoutine')}</a>
          </div>
        </div>
      )}
      {nudge && (
        <div className="card rt-suggest" role="status">
          <p>{t('home.commute.nudge')}</p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => { setNudgeNo(true); try { localStorage.setItem(NUDGE_NO_KEY, '1'); } catch { /* private mode */ } }} style={{ flex: 1 }}>{t('home.pick.no')}</button>
            <a className="btn" href="/alerts" style={{ flex: 2 }}>{t('home.commute.nudgeBtn')}</a>
          </div>
        </div>
      )}
      {homeSheet && (
        <Sheet label={t('home.home.setTitle')} onClose={() => setHomeSheet(false)}>
          <h2>{t('home.home.setTitle')}</h2>
          <p className="muted">{t('home.home.setDesc')}</p>
          {home && <p className="hp-now"><MapPin size={16} aria-hidden /><span><small>{t('home.home.now')}</small><b>{home.name}</b>{home.addr && <small>{home.addr}</small>}</span></p>}
          <HomePlaceSearch onPick={pickHome} />
        </Sheet>
      )}
      {editFavs && <FavEditSheet onClose={() => setEditFavs(false)} />}
      {subAlertForm && (
        <SubwayAlertSheet name={subAlertForm.name} line={subAlertForm.line} dir={subAlertForm.dir} kind="arrival" walkMin={subAlertForm.walkMin}
          onClose={() => setSubAlertForm(null)}
          onSaved={() => { setSubAlertForm(null); buzz(); loadSubwayAlerts().then(setSubAlerts).catch(() => {}); }} />
      )}

      <div className="section-title"><span>{t('home.pick.shortcuts')}</span></div>
      <div className="pick-tiles">
        <div className="pick-tile">
          <Link className="pick-main" href="/buses">
            <span className="pick-ico" aria-hidden><Bus size={22} strokeWidth={1.75} /></span>
            <b>{t('home.bus')}<span aria-hidden>›</span></b><span className="muted">{busSub}</span>
          </Link>
          {busSrc !== 'favorite' && !outOn && preview(busSrc, busStop === undefined ? undefined : busStop ? favLabel(busStop) : null, bus, '/buses', 'Stop')}
        </div>
        <div className="pick-tile">
          <Link className="pick-main" href="/subway">
            <span className="pick-ico" aria-hidden><TrainFront size={22} strokeWidth={1.75} /></span>
            <b>{t('home.subway')}<span aria-hidden>›</span></b><span className="muted">{subSub}</span>
          </Link>
          {subSrc !== 'favorite' && preview(subSrc, station === undefined ? undefined : station ? subwayFavLabel(station) : null, train, '/subway', 'Station')}
        </div>
      </div>

      {loadErr ? <><div className="section-title"><span>{t('home.pick.myAlerts')}</span></div><LoadError what={t('home.err.myAlerts')} onRetry={loadMine} /></>
        : me === null ? <HomeIntro /> : <MyAlerts me={me} alerts={alerts} subway={subAlerts} home />}
      </div>
    </div>
  );
}
