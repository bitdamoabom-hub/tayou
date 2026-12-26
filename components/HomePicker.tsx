'use client';
// Home: where to board and where the buses go (외출, HomeOut), or on a commute / the way home the sky header and its "지금 나가면" card (favorite or nearest bus/train, 버스·지하철 switch), then favorites, the "지금" card
// (notice / last train), 아까 본 곳 and the doors to 버스 and 지하철 — and, logged out, what tayou does. The alert card (HomeAsk) sits right under the 외출 list.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { DEFAULT_STOPS, kstNow, LAST_MIN, sameBus, type Arrival } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel } from '@/lib/subway-favorites.ts';
import { busKey, pickMyBus, pickStartStop } from '@/lib/my-bus.ts';
import { isNight, nowKind } from '@/lib/home-now.ts';
import { clockText, minutesUntil } from '@/lib/subway-tt.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, ampm, statusOf, subwayStatusOf, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { arrivalPollMs } from '@/lib/poll.ts';
import { useLive } from '@/lib/use-live.ts';
import { dataTime } from '@/lib/eta.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { previewSource } from '@/lib/nearby.ts';
import { byDistance, distM, snapNear } from '@/lib/geo.ts';
import { pickScene, readHome, saveHome, sceneMark, SCENE_KEY, type HomePlace, type Scene } from '@/lib/prefs.ts';
import { LINES, soonTrains, type SubwayDirection, type SubwayLine, type SubwayStation } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { track } from '@/lib/track.ts';

import { HOME_M } from '@/lib/near-stops.ts';
import { HERO_MODE_KEY, heroPick, parseMode, type HeroMode } from '@/lib/home-hero.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import { isHoliday } from '@/lib/holidays.ts';
import { BOARD_KEY, suggestLeave, wayKey } from '@/lib/leave-time.ts';
import { activeRoutine, nextRoutine, routineLabel, suggestRoutine, transferStage, ROUTINE_LOG_KEY, ROUTINE_NO_KEY, XFER_KEY, type Routine } from '@/lib/routine.ts';
import { useWeather } from '@/lib/use-weather.ts';
import type { Station } from './StationSheet.tsx';
import FavRow from './FavRow.tsx';
import FavEditSheet from './FavEditSheet.tsx';
import HomeIntro from './HomeIntro.tsx';
import LoadError from './LoadError.tsx';
import { NowLast, NowNotice, type NoticeNow } from './HomeNow.tsx';
import HomeHero, { HeroVerdict, type HeroItem } from './HomeHero.tsx';
import HomeRideCard from './HomeRideCard.tsx';
import HomeCommute from './HomeCommute.tsx';
import HomeOut from './HomeOut.tsx';
import type { RailAlert, RailWayId } from './HomeAsk.tsx';
import HomeLower from './HomeLower.tsx';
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
import { minText } from './useDeparture.ts';
import { hm } from './HomeNow.tsx';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { Bell, Briefcase, Bus, Check, ChevronRight, House, MapPin, Megaphone, Search, TrainFront, TriangleAlert, Zap } from 'lucide-react';

const NUDGE_NO_KEY = 'tayou.commuteNudgeNo'; // "괜찮아요" on the 출퇴근 등록 card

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
  const [subReady, setSubReady] = useState(false);
  const [often, setOften] = useState<ReturnType<typeof suggestLeave>>(null); // a train I usually board (this device's 탔어요 log)
  const geo = useGeo(true);
  const start = useRef(geo.pos);
  start.current ??= geo.pos; // the first fix: walking doesn't turn 외출 into 집으로
  const busFavs = useFavorites();
  const subFavs = useSubwayFavorites();
  const [nearStop, setNearStop] = useState<(Station & { dist: number }) | null | undefined>(undefined);
  const [nearStation, setNearStation] = useState<SubwayStation | null | undefined>(undefined);
  const [mode, setMode] = useState<HeroMode>('auto');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickDone, setQuickDone] = useState<string | null>(null);
  const [subAlertForm, setSubAlertForm] = useState<{ name: string; line: Pick<SubwayLine, 'id' | 'name' | 'timetable'>; dir: Pick<SubwayDirection, 'updn' | 'heading'> & Partial<SubwayDirection>; walkMin: number | null; leaveAt?: string } | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null); // where HomeNear puts the alert card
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
      setAlerts(b); setSubAlerts(s); setSubReady(true);
    }).catch(() => setLoadErr(true));
  };
  useEffect(loadMine, []);
  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p); // shared CDN cache; re-sorted by the real position
    const c = new AbortController(), { signal } = c;
    const failed = <T,>(old: T | undefined) => (old === undefined && !signal.aborted ? null : old); // no signal on the way: the last ones stay
    fetch(`/api/stations?near=${q.lng},${q.lat}&r=1000`, { signal }).then(r => r.json())
      .then(d => setNearStop(byDistance(p, (d.stations ?? []) as Station[])[0] ?? null)).catch(() => setNearStop(failed));
    fetch(`/api/subway/stations?near=${q.lng},${q.lat}`, { signal }).then(r => r.json())
      .then(d => setNearStation(byDistance(p, (d.stations ?? []) as SubwayStation[])[0] ?? null)).catch(() => setNearStation(failed));
    return () => c.abort();
  }, [geo.pos]);

  const loggedIn = !!me;
  const meWait = me === undefined && !loadErr; // login unknown after a failure: show what's nearby meanwhile
  const busSrc = meWait || busFavs === null ? 'wait' : previewSource({ loggedIn, favCount: busFavs.length, geo: geo.state });
  const subSrc = meWait || subFavs === null ? 'wait' : previewSource({ loggedIn, favCount: subFavs.length, geo: geo.state });

  // 지금 상황 (docs/tayou-ux-redesign-plan.md §4): 출근·퇴근 while a routine is in effect (HomeCommute), 집으로 at night / weekends away
  // from 내 집 (HomeGoHome), else 외출 (the stops near here in place of the header, HomeOut). A chip picked holds for today (lib/prefs.ts sceneMark).
  const now = kstNow(new Date());
  const active = activeRoutine(routines ?? [], now, isHoliday(now.date));
  const later = nextRoutine(routines ?? [], now, isHoliday(now.date));
  const [scenePicked, setScenePicked] = useState<string | null>(null);
  const [home, setHome] = useState<HomePlace | null>(null);
  const [homeSheet, setHomeSheet] = useState(false);
  const [nudgeNo, setNudgeNo] = useState(true);
  const [emptyAt, setEmptyAt] = useState<typeof geo.pos>(null); // no stops near there: the usual card, until I come to some
  useEffect(() => {
    if (emptyAt && emptyAt !== geo.pos && [nearStop?.dist, nearStation?.dist].some(d => d !== undefined && d <= HOME_M)) setEmptyAt(null);
  }, [nearStop, nearStation]); // eslint-disable-line react-hooks/exhaustive-deps -- they answer after geo.pos has changed
  useEffect(() => {
    try { setScenePicked(localStorage.getItem(SCENE_KEY)); setNudgeNo(localStorage.getItem(NUDGE_NO_KEY) === '1'); } catch { /* private mode */ }
    setHome(readHome());
  }, []);
  const scene = pickScene({ picked: scenePicked, today: now.date, routineId: active?.id ?? null, homeDist: home && start.current ? distM(start.current, home) : null,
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
  useEffect(() => {
    if (!me || !subFavs || !subReady) return setOften(null);
    try {
      const log = JSON.parse(localStorage.getItem(BOARD_KEY) ?? '[]'), no = JSON.parse(localStorage.getItem(ROUTINE_NO_KEY) ?? '[]');
      setOften(suggestLeave(Array.isArray(log) ? log : [], kstNow(new Date()).date, Array.isArray(no) ? no : [], name => subFavs.find(f => f.name === name)?.walkMin ?? 5));
    } catch { setOften(null); }
  }, [me, subFavs, subReady]);
  const usual = often && !subAlerts.some(a => a.kind === 'arrival' && !a.once_on && a.name === often.name && a.line_id === often.lineId && a.updn === often.updn) ? often : null;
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

  const outOn = scene === 'out' && !emptyAt; // HomeOut in place of the card: it asks for its own stop, this one shows nowhere
  const busLive = useLive(busStop && !outOn ? `/api/stations/${busStop.region}/${busStop.id}/arrivals` : null, d => ({ list: d.arrivals as Arrival[], at: new Date(dataTime(Date.now(), d.age)) }), d => arrivalPollMs(d.arrivals));
  const soonest = busLive?.list.filter(x => x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!)[0];
  // Trains at my station, soonest first: the header (and its next two).
  const trainLive = useLive(station && !outOn ? `/api/subway/arrivals?name=${encodeURIComponent(station.name)}` : null, d => {
    const at = Date.now();
    return { all: soonTrains(d.lines ?? [], at).map(x => ({ ...x, at, heading: x.dir.heading })) };
  });

  // "지금": a 지연·무정차 notice on my station's lines → tonight's last train (from a 막차 alert) → my bus. Spec: 2026-11-15-home-now-design.md.
  const myStation = subSrc === 'favorite' ? rSub ?? subFavs![0] : null;
  const notice = useLive(myStation ? `/api/subway/notices?name=${encodeURIComponent(myStation.name)}` : null,
    d => ((d.notices ?? []) as NoticeNow[]).sort((x, y) => Number(y.here) - Number(x.here))[0] ?? null);
  const clock = now.time;
  const lastAlert = subAlerts.find(a => a.kind === 'last' && a.active);
  const night = isNight(clock);
  const last = useLive(lastAlert && night ? `/api/subway/last?name=${encodeURIComponent(lastAlert.name)}&line=${lastAlert.line_id}&updn=${encodeURIComponent(lastAlert.updn)}` : null,
    d => (d.last ? (d.last.time as string) : null));
  const lastMin = last && lastAlert ? minutesUntil(last, clock) : null; // last stays for one render after the alert is turned off
  const pick = (busSrc === 'favorite' || xBus) && busStop && busLive ? pickMyBus(busLive.list, busStop, watching) : null;
  const kind = me ? nowKind({ notice, lastMin, bus: false }) : null; // my bus is in the header now
  const nowCard = kind === 'notice' ? <NowNotice station={myStation!.name} notice={notice!} />
    : kind === 'last' && !(outOn && nearStation?.name === lastAlert!.name && nearStation.dist! <= HOME_M) ? <NowLast last={{ name: lastAlert!.name, lineId: lastAlert!.line_id, heading: lastAlert!.heading, time: last!, minutes: lastMin!,
      walkMin: subFavs?.find(f => f.name === lastAlert!.name)?.walkMin ?? null }} />
    : null;

  // Header: the bus (routine's own route → alert → ★ pinned → soonest at a favorite; soonest nearby) or the train, per the switch.
  const byRoutine = rBus ? 'bus' : rSub ? 'subway' : null; // the routine in effect wins over the 버스·지하철 switch
  const routineArr = byRoutine === 'bus' && !xfer && routine?.routeId
    ? busLive?.list.find(x => sameBus(x, { routeId: routine.routeId!, staOrder: routine.staOrder }) && x.predictTimeSec1 !== null) : undefined;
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
  // 서울시 돌발정보 on the hero bus's way (10 stops before mine) or near my stop (500 m); spec 2026-11-25-seoul-citydata-design.md §3-4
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

  type AtStop = Pick<Station, 'region' | 'id'>;
  const quickKey = (s: AtStop, a: Arrival) => `${s.region}:${s.id}:${busKey(a)}`;
  const mineAt = (s: AtStop, a: Arrival) => (x: AlertItem) => x.region === s.region && x.station_id === s.id && sameBus(a, { routeId: x.route_id, staOrder: x.sta_order });
  const isWatched = (s: AtStop, a: Arrival) => quickDone === quickKey(s, a) || watching.some(mineAt(s, a));
  const heroBusWatching = hero?.kind === 'bus' && !!busStop && !!heroBus && isWatched(busStop, heroBus);

  async function quickBusAlert(stop: Pick<Station, 'region' | 'id' | 'name'>, a: Arrival) {
    if (quickBusy) return;
    if (!me) return requestLogin(t('alerts.login.why'));
    setQuickBusy(true);
    if (push.state === 'off') await push.enable();
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        once: true, region: stop.region, stationId: stop.id, stationName: stop.name,
        routeId: a.routeId, routeName: a.routeName, staOrder: a.staOrder, threshold: DEFAULT_STOPS,
      }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setQuickBusy(false);
    if (r?.ok) {
      track('alert_create', { mode: 'bus', kind: 'once', from: 'home' });
      buzz();
      setQuickDone(quickKey(stop, a));
      notify(t('alerts.once.savedStops', { name: a.routeName, n: DEFAULT_STOPS, time: d?.endTime ?? '' }));
      loadAlerts().then(setAlerts).catch(() => {});
      return;
    }
    if (r?.status === 401) return requestLogin(t('alerts.login.why'));
    notify(d?.error ?? t('alerts.err.createRetry'));
  }

  const quickSubwayAlert: RailAlert['ask'] = o => {
    if (!me) return requestLogin(t('alerts.login.why'));
    setSubAlertForm({ ...o, walkMin: subFavs?.find(f => f.name === o.name)?.walkMin ?? o.walk ?? null });
  };

  const busOff = (stop: Pick<Station, 'region' | 'id'>, a: Arrival) => {
    const mine = watching.filter(x => x.once_on).find(mineAt(stop, a));
    return mine ? async () => {
      setQuickBusy(true);
      const ok = await fetch(`/api/alerts/${mine.id}`, { method: 'DELETE' }).then(r => r.ok || r.status === 404, () => false); // 404: already gone
      setQuickBusy(false);
      if (!ok) return notify(t('alerts.err.delete'));
      buzz(); setQuickDone(null); setAlerts(l => l.filter(x => x.id !== mine.id));
      notify(t('home.ask.offDone', { name: t('home.seen.bus', { no: a.routeName }) }));
    } : null;
  };

  /** Tonight's last train, on or off. One at a time (lib/plan.ts): the other way at this station gives its place up, one at another station does not. */
  async function toggleLast(w: RailWayId) {
    if (quickBusy) return;
    if (!me) return requestLogin(t('alerts.login.why'));
    setQuickBusy(true);
    const turn = (id: string, active: boolean) => fetch(`/api/subway/alerts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active }) }).catch(() => null);
    const lasts = subAlerts.filter(a => a.kind === 'last'), mine = lasts.find(a => a.name === w.name && a.line_id === w.lineId && a.updn === w.updn);
    const name = t('home.toward', { dest: stationName(w.heading, lang) }), old = mine?.active ? undefined : lasts.find(a => a.active && a.name === w.name);
    if (!mine?.active && push.state === 'off') await push.enable();
    const freed = !old || !!(await turn(old.id, false))?.ok;
    const r = !freed ? null : mine ? await turn(mine.id, !mine.active)
      : await fetch('/api/subway/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...w, kind: 'last', days: 127 }) }).catch(() => null);
    if (!r?.ok && old) await turn(old.id, true);
    const d = r?.ok ? null : await r?.json().catch(() => null);
    await loadSubwayAlerts().then(setSubAlerts).catch(() => {});
    setQuickBusy(false);
    if (r?.status === 401) return requestLogin(t('alerts.login.why'));
    if (!r?.ok) return notify(d?.error ?? t('alerts.err.createRetry'));
    buzz();
    if (!mine?.active) track('alert_create', { mode: 'subway', kind: 'last', from: 'home' });
    notify(mine?.active ? t('home.ask.offDone', { name: t('home.ask.lastName', { way: name }) }) : old ? t('home.ask.lastSwap', { name }) : t('home.ask.lastOn', { n: LAST_MIN }));
  }
  const liveSubs = subAlerts.filter(a => a.active && subwayStatusOf(a) !== 'ended');
  const railAlert: RailAlert = { busy: quickBusy, ask: quickSubwayAlert, last: toggleLast,
    on: (kind, w) => !!me && liveSubs.some(a => a.kind === kind && a.name === w.name && a.line_id === w.lineId && a.updn === w.updn),
    onceOff: w => {
      const mine = liveSubs.find(a => a.once_on && a.name === w.name && a.line_id === w.lineId && a.updn === w.updn);
      return mine ? async () => {
        setQuickBusy(true);
        const r = await fetch(`/api/subway/alerts/${mine.id}`, { method: 'DELETE' }).catch(() => null);
        setQuickBusy(false);
        if (!r?.ok) return notify(t('alerts.err.delete'));
        buzz(); setSubAlerts(l => l.filter(x => x.id !== mine.id));
        notify(t('home.ask.offDone', { name: `${stationLabel(mine.name, lang)} ${t('home.toward', { dest: stationName(mine.heading, lang) })}` }));
      } : null;
    } };
  const onCount = me ? alerts.filter(a => a.active && statusOf(a, me.pausedUntil) !== 'ended').length + liveSubs.length : 0;
  const favKeys = new Set(me ? [...(busFavs ?? []).map(f => `stop:${f.region}:${f.id}`), ...(subFavs ?? []).map(f => `station:${f.name}`)] : []);

  const heroCanQuickBus = !!heroBus && canQuickOnceBus(heroBus.locationNo1, heroBus.predictTimeSec1);
  const heroAction = hero?.kind === 'bus' && busStop && heroBus && (heroBusWatching || heroCanQuickBus) ? (
    <button type="button" className={`hh-qalert${heroBusWatching ? ' on' : ''}`} disabled={quickBusy || heroBusWatching} onClick={() => quickBusAlert(busStop, heroBus)}>
      {heroBusWatching ? <><Check size={14} aria-hidden /> {t('home.pick.alertOn')}</>
        : <><Zap size={14} aria-hidden /> {t('home.pick.quickBusAlert', { n: DEFAULT_STOPS })}</>}
    </button>
  ) : hero?.kind === 'subway' && station && tb && !tb.l.noAlerts ? (
    <button type="button" className="hh-qalert" onClick={() => quickSubwayAlert({ name: station.name, line: tb.l, dir: tb.dir })}>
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
  const nudge = me && routines?.length === 0 && !suggest && !usual && !nudgeNo;
  const rideCard = loggedIn && <HomeRideCard loggedIn={loggedIn} />;

  return (
    <div className="page">
      {outOn ? (
          <HomeOut pos={geo.pos} dot={geo.dot} geo={geo} onEmpty={() => setEmptyAt(geo.pos)} railAlert={railAlert} slot={slot} top={<>{rideCard}{nowCard}</>}
            busAlert={{ on: isWatched, busy: quickBusy, ask: quickBusAlert, off: busOff }}
            modes={<>
              {active && <button type="button" className="hn-mode" onClick={() => chooseScene('commute')}><Briefcase size={20} aria-hidden />{routineLabel(active.label, t)}</button>}
              <button type="button" className="hn-mode" onClick={() => chooseScene('home')}><House size={20} aria-hidden />{t('home.mode.home')}</button>
            </>} />
      ) : <HomeHero item={hero} mode={mode} onMode={chooseMode} showSwitch={!!busStop && !!station} empty={heroEmpty} weather={weather} lastSoon={lastMin !== null} action={heroAction}
        chips={chips} commute={commute}
        sub={byRoutine && routine ? (xfer ? t('home.pick.routineXfer', { label: routineLabel(routine.label, t), off: stopLabel(xfer.off.name), n: xfer.walk })
          : t('home.pick.routine', { label: routineLabel(routine.label, t), start: routine.startTime, end: routine.endTime }))
          : lastMin !== null ? t('home.pick.last', { clock: clockText(last!), left: hm(lastMin, t) }) : undefined}>
        {hero?.kind === 'bus' && pick && heroBus === pick.arrival && (
          <HeroVerdict paid={paid} weather={weather} a={pick.arrival} walkMin={(busStop as Favorite).walkMin ?? pick.alert?.lead_min ?? null} at={busLive!.at} />
        )}
        {hero?.kind === 'bus' && (way || nearAcc) && (
          <div className="cm-hint warn" role="status">
            <TriangleAlert size={15} aria-hidden />
            <span>{way ? <><b>{t('home.pick.accWay', { acc: accName(way.type, t, way.kind) })}</b> · {t('home.pick.mayBeLate')}</>
              : <><b>{t('home.pick.accNear', { acc: accName(nearAcc!.type, t, nearAcc!.kind) })}</b>{clearText(nearAcc!, Date.now(), t) && ` · ${clearText(nearAcc!, Date.now(), t)}`}</>}</span>
          </div>
        )}
        {heroReport && KINDS[heroReport.kind] && (
          <Link className={`cm-hint ${KINDS[heroReport.kind].tone}`} href={`${hero!.href}${hero!.href.includes('?') ? '&' : '?'}tab=story`}>
            <Megaphone size={15} aria-hidden /><span><b>{t('home.pick.reports', { kind: reportShort(heroReport.kind, t), n: heroReport.count })}</b> · {heroReport.targetName} · {agoText(Date.parse(heroReport.at), Date.now(), t)}</span>
          </Link>
        )}
      </HomeHero>}
      <div className="hh-over">
      <div className="hl">
        <section className="hl-card">
          <div ref={setSlot} />
          {onCount > 0 && <Link className="hl-more" href="/alerts"><span>{t('home.ask.mine', { n: onCount })}</span><ChevronRight size={18} aria-hidden /></Link>}
        </section>
      </div>
      {!outOn && rideCard}
      {!outOn && <Link className="card rp-home" href="/map?go=1"><Search size={18} aria-hidden /><span>{t('route.homeAsk')}</span></Link>}
      {me && <FavRow bus={busFavs ?? []} subway={subFavs ?? []} onEdit={() => setEditFavs(true)} />}
      {me && busFavs && subFavs && <MyRoadNews places={myPlaces(busFavs, subFavs, alerts, subAlerts)} />}
      {!outOn && nowCard}
      {usual && (
        <div className="card rt-suggest" role="status">
          <p><b>{t('subway.lv.often', { station: stationLabel(usual.name, lang), dest: stationName(usual.heading, lang), time: ampm(usual.time, t) })}</b><br />
            <span className="muted">{t('subway.lv.oftenWhy')}</span></p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => { sayNo(wayKey(usual)); setOften(null); }} style={{ flex: 1 }}>{t('home.pick.no')}</button>
            <button className="btn" onClick={() => setSubAlertForm({ name: usual.name, line: { id: usual.lineId, name: LINES[usual.lineId]?.name ?? '' }, dir: usual, walkMin: usual.walk, leaveAt: usual.time })} style={{ flex: 2 }}>{t('subway.lv.oftenGo')}</button>
          </div>
        </div>
      )}
      {!usual && suggest && suggestName && (
        <div className="card rt-suggest" role="status">
          <p><b>{suggestName}</b> · {t('home.pick.suggest', { h: Number(suggest.startTime.slice(0, 2)) + 1 })}<br />
            <span className="muted">{t('home.pick.suggestWhy')}</span></p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => sayNo(suggest.key)} style={{ flex: 1 }}>{t('home.pick.no')}</button>
            <a className="btn" href="/alerts?make=1" onClick={() => sayNo(suggest.key)} style={{ flex: 2 }}>{t('home.pick.makeRoutine')}</a>
          </div>
        </div>
      )}
      {nudge && (
        <div className="card rt-suggest" role="status">
          <p>{t('home.commute.nudge')}</p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => { setNudgeNo(true); try { localStorage.setItem(NUDGE_NO_KEY, '1'); } catch { /* private mode */ } }} style={{ flex: 1 }}>{t('home.pick.no')}</button>
            <a className="btn" href="/alerts?make=1" style={{ flex: 2 }}>{t('home.commute.nudgeBtn')}</a>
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
        <SubwayAlertSheet name={subAlertForm.name} line={subAlertForm.line} dir={subAlertForm.dir} kind="arrival" walkMin={subAlertForm.walkMin} once={!subAlertForm.leaveAt} leaveAt={subAlertForm.leaveAt}
          onClose={() => setSubAlertForm(null)}
          onSaved={say => { setSubAlertForm(null); buzz(); if (say) notify(say); loadSubwayAlerts().then(setSubAlerts).catch(() => {}); }} />
      )}

      <HomeLower favs={favKeys} />

      {loadErr ? <><div className="section-title"><span>{t('home.pick.myAlerts')}</span></div><LoadError what={t('home.err.myAlerts')} onRetry={loadMine} /></>
        : me === null && <HomeIntro />}
      </div>
    </div>
  );
}
