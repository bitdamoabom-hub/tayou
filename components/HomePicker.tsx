'use client';
// Home: the sky header and its "지금 나가면" card (favorite or nearest bus/train, 버스·지하철 switch), then favorites, the "지금" card
// (notice / last train), 버스 and 지하철 with a one-line live preview, then 내 알림 — or, logged out, what tayou does.
import { useEffect, useRef, useState } from 'react';
import { KEEP_STALE_MS } from '@/lib/stale.ts';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel } from '@/lib/subway-favorites.ts';
import { pickMyBus, pickStartStop } from '@/lib/my-bus.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { nowKind } from '@/lib/home-now.ts';
import { clockText, minutesUntil } from '@/lib/subway-tt.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, statusOf, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { dataTime } from '@/lib/eta.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { previewSource } from '@/lib/nearby.ts';
import { byDistance, formatDist, snapNear } from '@/lib/geo.ts';
import { secondsLeft, stationTitle, type SubwayLine, type SubwayStation } from '@/lib/subway.ts';
import { HERO_MODE_KEY, heroPick, parseMode, type HeroMode } from '@/lib/home-hero.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import { isHoliday } from '@/lib/holidays.ts';
import { activeRoutine, suggestRoutine, transferStage, ROUTINE_LOG_KEY, ROUTINE_NO_KEY, XFER_KEY, type Routine } from '@/lib/routine.ts';
import { useWeather } from '@/lib/use-weather.ts';
import type { Station } from './StationSheet.tsx';
import MyAlerts from './MyAlerts.tsx';
import FavRow from './FavRow.tsx';
import FavEditSheet from './FavEditSheet.tsx';
import HomeIntro from './HomeIntro.tsx';
import LoadError from './LoadError.tsx';
import { NowLast, NowNotice, type NoticeNow } from './HomeNow.tsx';
import HomeHero, { HeroVerdict, type HeroItem } from './HomeHero.tsx';
import { usePlace } from './PlaceTicker.tsx';
import { useCity } from '@/lib/use-city.ts';
import { accName, clearText } from '@/lib/city.ts';
import { MyRoadNews } from './MyRoadNews.tsx';
import { agoText, KINDS, myPlaces } from '@/lib/community.ts';
import { Bus, MapPin, Megaphone, TrainFront, TriangleAlert } from 'lucide-react';

const REFRESH_MS = 30_000;
const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);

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

  // 출퇴근 루틴: inside its window (and on 자동) the header shows that favorite instead of the first one.
  const now = kstNow(new Date());
  const routine = activeRoutine(routines ?? [], now, isHoliday(now.date));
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

  const busLive = useLive(busStop ? `/api/stations/${busStop.region}/${busStop.id}/arrivals` : null, d => ({ list: d.arrivals as Arrival[], at: new Date(dataTime(Date.now(), d.age)) }), d => arrivalPollMs(d.arrivals));
  const soonest = busLive?.list.filter(x => x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!)[0];
  const bus = busLive === undefined ? undefined : busLive === null ? null : soonest ? `${soonest.routeName} ${mins(soonest.predictTimeSec1!)}` : '지금 오는 버스 정보가 없어요';
  // Trains at my station, soonest first: the header (and its next two), and (nearest station only) the preview line.
  const trainLive = useLive(station ? `/api/subway/arrivals?name=${encodeURIComponent(station.name)}` : null, d => {
    const now = Date.now();
    const all: { sec: number; at: number; l: SubwayLine; heading: string; t: SubwayLine['directions'][number]['trains'][number] }[] = [];
    for (const l of (d.lines ?? []) as SubwayLine[]) for (const dir of l.directions) for (const t of dir.trains) {
      const s = secondsLeft(t, now);
      if (s.sec !== null && !s.stale) all.push({ sec: s.sec, at: now, l, heading: dir.heading, t });
    }
    all.sort((a, b) => a.sec - b.sec);
    return { best: all[0] ?? null, all };
  });
  const train = trainLive === undefined ? undefined : trainLive === null ? null
    : trainLive.best ? `${trainLive.best.l.name} · ${trainLive.best.heading} 방면 ${mins(trainLive.best.sec)}` : '지금 오는 열차 정보가 없어요';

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

  const preview = (src: string, label: string | null | undefined, live: string | null | undefined, href: string, what: string) => {
    if (src === 'ask') return <button className="pick-ask" onClick={geo.ask}><MapPin size={16} aria-hidden /> 위치 허용하고 가까운 {what} 보기</button>;
    if (src === 'search') return null; // the header already says location is off and offers both searches
    if (src === 'wait' || label === undefined || (label && live === undefined)) return <div className="skeleton pick-skel" />;
    if (!label) return <Link className="pick-line muted" href={href}>가까운 {what}을 찾지 못했어요</Link>;
    return <Link className="pick-line" href={href}><span>{label}</span><b>{live ?? '도착정보를 불러오지 못했어요'}</b></Link>;
  };

  // Header: the bus (alert → ★ pinned → soonest at a favorite; soonest nearby) or the train, per the switch.
  const heroBus = busStop && busLive ? pick?.arrival ?? soonest ?? null : null;
  const busItem: HeroItem | null | undefined = !busStop ? (busStop === undefined || busSrc === 'wait' ? undefined : null)
    : busLive === undefined ? undefined : !heroBus ? null : {
      kind: 'bus', sec: heroBus.predictTimeSec1, at: busLive!.at.getTime(), stops: heroBus.locationNo1,
      place: favLabel(busStop), badge: heroBus.routeName, color: '', href: xn?.kind === 'bus'
        ? `/bus?${new URLSearchParams({ route: xn.routeId, name: xn.routeName, s: xn.stationId, rg: xn.region })}` : busSrc === 'nearby' ? '/buses?stop=near' : `/buses?stop=${busStop.region}:${busStop.id}`, // nearby: same query as /buses, so its nearest
      left: [heroBus.locationNo1 !== null ? `${heroBus.locationNo1}정거장 전` : `${heroBus.routeDestName} 방면`,
        heroBus.remainSeatCnt1 !== null && heroBus.remainSeatCnt1 >= 0 ? `${heroBus.remainSeatCnt1}석` : null].filter(Boolean).join(' · '),
      next: busLive!.list.filter(x => x !== heroBus && x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!).slice(0, 2)
        .map(x => ({ key: `${x.routeId}`, badge: x.routeName, color: '', t: mins(x.predictTimeSec1!), s: x.locationNo1 !== null ? `${x.locationNo1}정거장 전` : '' })),
    };
  // changing to a train: only its line and way
  const trains = xn?.kind === 'subway' ? trainLive?.all.filter(x => x.l.id === xn.lineId && x.heading === xn.heading) : trainLive?.all;
  const tb = trains?.[0];
  const subItem: HeroItem | null | undefined = !station ? (station === undefined || subSrc === 'wait' ? undefined : null)
    : trainLive === undefined ? undefined : !tb ? null : {
      kind: 'subway', sec: tb.sec, at: tb.at, stops: tb.t.arriving ? 0 : tb.t.stops,
      place: `${stationTitle(station.name)} ${tb.heading} 방면`, badge: tb.l.name, color: tb.l.color,
      href: `/subway?station=${encodeURIComponent(station.name)}`, left: tb.t.now ? `${tb.t.now} · ${tb.t.dest}행` : `${tb.t.dest}행`,
      next: trains!.slice(1, 3).map(x => ({ key: `${x.l.id}|${x.t.no}|${x.heading}`, badge: x.l.name, color: x.l.color, t: mins(x.sec), s: `${x.heading} 방면` })),
    };
  const byRoutine = mode === 'auto' && (rBus || rSub) ? (rBus ? 'bus' : 'subway') : null;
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
    ? <button className="hh-ask" onClick={geo.ask}><MapPin size={16} aria-hidden /> 위치를 허용하면 가까운 정류장·역 도착을 바로 보여 드려요</button>
    : busSrc === 'search' && subSrc === 'search' ? (
      <div className="hh-off">
        <span>위치가 꺼져 있어요</span>
        <p>이름으로 찾아도 도착 정보를 바로 볼 수 있어요.</p>
        <div className="hh-off-btns">
          <Link className="btn" href="/map?find=1"><Bus size={16} aria-hidden /> 정류장 찾기</Link>
          <Link className="btn ghost" href="/subway"><TrainFront size={16} aria-hidden /> 역 찾기</Link>
        </div>
      </div>
    )
    // null live = refreshes failed for over KEEP_STALE_MS (useLive keeps trying every 30 s)
    : (busStop && busLive === null) || (station && trainLive === null)
      ? <span>도착정보를 불러오지 못했어요. 잠시 후 자동으로 다시 불러올게요.</span>
      : <span>지금 오는 버스·열차 정보가 없어요</span>;

  const busSub = me ? `즐겨찾기 ${busFavs?.length ?? 0}곳 · 알림 ${alerts.length}개` : '내 주변 정류장';
  const subSub = subSrc === 'favorite' ? `즐겨찾기 ${subFavs!.length}곳` : nearStation ? `가까운 역 · ${nearStation.name} ${formatDist(nearStation.dist ?? 0)}` : '내 주변 역';

  return (
    <div className="page">
      <HomeHero item={hero} mode={mode} onMode={chooseMode} showSwitch={!!busStop && !!station} empty={heroEmpty} weather={weather} lastSoon={lastMin !== null}
        sub={byRoutine && routine ? (xfer ? `${routine.label} 루틴 · ${xfer.off.name}에서 갈아타기 · 걸어서 ${xfer.walk}분` : `${routine.label} 루틴 · ${routine.startTime}–${routine.endTime}`)
          : lastMin !== null ? `오늘 막차 ${clockText(last!)} · ${lastMin >= 60 ? `${Math.floor(lastMin / 60)}시간 ${Math.round(lastMin % 60)}분` : `${Math.round(lastMin)}분`} 남음` : undefined}>
        {hero?.kind === 'bus' && pick && heroBus === pick.arrival && (
          <HeroVerdict paid={limitPlan(me?.plan ?? 'free', plansOn()) === 'paid'} weather={weather} a={pick.arrival} walkMin={(busStop as Favorite).walkMin ?? pick.alert?.lead_min ?? null} at={busLive!.at} />
        )}
        {hero?.kind === 'bus' && (way || nearAcc) && (
          <div className="cm-hint warn" role="status">
            <TriangleAlert size={15} aria-hidden />
            <span>{way ? <><b>오는 길에 {accName(way.type)}</b> · 평소보다 늦을 수 있어요</>
              : <><b>정류장 근처 {accName(nearAcc!.type)}</b>{clearText(nearAcc!, Date.now()) && ` · ${clearText(nearAcc!, Date.now())}`}</>}</span>
          </div>
        )}
        {heroReport && KINDS[heroReport.kind] && (
          <Link className={`cm-hint ${KINDS[heroReport.kind].tone}`} href={`${hero!.href}${hero!.href.includes('?') ? '&' : '?'}tab=story`}>
            <Megaphone size={15} aria-hidden /><span><b>{KINDS[heroReport.kind].short} 제보 {heroReport.count}</b> · {heroReport.targetName} · {agoText(Date.parse(heroReport.at), Date.now())}</span>
          </Link>
        )}
      </HomeHero>
      <div className="hh-over">
      {me && <FavRow bus={busFavs ?? []} subway={subFavs ?? []} onEdit={() => setEditFavs(true)} />}
      {me && busFavs && subFavs && <MyRoadNews places={myPlaces(busFavs, subFavs, alerts, subAlerts)} />}
      {nowCard}
      {suggest && suggestName && (
        <div className="card rt-suggest" role="status">
          <p><b>{suggestName}</b> · 평일 {Number(suggest.startTime.slice(0, 2)) + 1}시쯤 자주 보시네요.<br />
            <span className="muted">출퇴근 루틴으로 만들면 그 시간에 나갈 때를 알려 드려요.</span></p>
          <div className="rt-actions">
            <button className="btn ghost" onClick={() => sayNo(suggest.key)} style={{ flex: 1 }}>괜찮아요</button>
            <a className="btn" href="/alerts" onClick={() => sayNo(suggest.key)} style={{ flex: 2 }}>출퇴근 루틴 만들기</a>
          </div>
        </div>
      )}
      {editFavs && <FavEditSheet onClose={() => setEditFavs(false)} />}

      <div className="section-title"><span>바로 가기</span></div>
      <div className="pick-tiles">
        <div className="pick-tile">
          <Link className="pick-main" href="/buses">
            <span className="pick-ico" aria-hidden><Bus size={22} strokeWidth={1.75} /></span>
            <b>버스<span aria-hidden>›</span></b><span className="muted">{busSub}</span>
          </Link>
          {busSrc !== 'favorite' && preview(busSrc, busStop === undefined ? undefined : busStop ? favLabel(busStop) : null, bus, '/buses', '정류장')}
        </div>
        <div className="pick-tile">
          <Link className="pick-main" href="/subway">
            <span className="pick-ico" aria-hidden><TrainFront size={22} strokeWidth={1.75} /></span>
            <b>지하철<span aria-hidden>›</span></b><span className="muted">{subSub}</span>
          </Link>
          {subSrc !== 'favorite' && preview(subSrc, station === undefined ? undefined : station ? subwayFavLabel(station) : null, train, '/subway', '역')}
        </div>
      </div>

      {loadErr ? <><div className="section-title"><span>내 알림</span></div><LoadError what="내 알림을" onRetry={loadMine} /></>
        : me === null ? <HomeIntro /> : <MyAlerts me={me} alerts={alerts} subway={subAlerts} home />}
      </div>
    </div>
  );
}
