'use client';
// /subway: arrivals at the nearest station (or the first favorite when logged in), by line and direction. Spec §4-3.
// Layout: the line's track panel with both directions' trains (SubwaySign), then the two directions side by side; the picked train's 알림·탔어요
// stay at the bottom, everything used now and then folds below. Design: docs/design/subway-samples-2026-12-24/night.html
import { startTransition, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Bus, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Footprints, Map as MapIcon, MapPin, Megaphone, Moon, OctagonX, PenLine, Pencil, Search, Star, Sunrise, TrainFront, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useSubwayFavorites, toggleSubwayFavorite, renameSubwayFavorite, setSubwayWalkMin } from '@/lib/subway-favorites.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { byDistance, distM, formatDist, snapNear } from '@/lib/geo.ts';
import { etaBand, verdict } from '@/lib/eta.ts';
import { kindText, lineIdOf, LINES, secondsLeft, stationTitle, statusNow, statusText, trackPos, updnText, type SubwayDirection, type SubwayLine, type SubwayStation, type SubwayTrain } from '@/lib/subway.ts';
import { lineName, stationLabel, stationName, stationShort } from '@/lib/station-names.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import StationToilets from './StationToilets.tsx';
import StationLockers from './StationLockers.tsx';
import StationEscalators from './StationEscalators.tsx';
import type { Locker, Toilet } from '@/lib/kric.ts';
import type { StationEscalators as EscalatorData } from '@/lib/escalators.ts';
import type { LastTrain } from '@/lib/subway-last.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { saveSeen } from '@/lib/seen.ts';
import { pollVisible } from '@/lib/poll.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadMe, loadSubwayAlerts, subwayStatusOf, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { saveMode } from '@/lib/mode.ts';
import { VERDICT } from './MyBusHero.tsx';
import Sheet, { goFromSheet } from './Sheet.tsx';
import SubwaySign, { type SignLane, type SignTrain } from './SubwaySign.tsx';
import WalkSheet from './WalkSheet.tsx';
import SubwayAlertSheet from './SubwayAlertSheet.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import RideSheet, { SUB_BEFORE_KEY, type Ride } from './RideSheet.tsx';
import PlaceTicker, { usePlace } from './PlaceTicker.tsx';
import { CitySheet, incidentTicks } from './CityInfo.tsx';
import { cityQuery, useCity } from '@/lib/use-city.ts';
import { congestName } from '@/lib/city.ts';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import WriteSheet from './WriteSheet.tsx';
import { AfterRideAsk, rememberRide } from './RideAsk.tsx';
import { useMyPlaces } from '@/lib/community-client.ts';
import { chipsFor } from '@/lib/community.ts';
import ExpressStopsSheet from './ExpressStopsSheet.tsx';
import { POSITION_LINES } from '@/lib/subway-graph.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import { fastForCards, FACILITIES, FACILITY_KEY, type FastExit, type FastSet, type FastTransfer } from '@/lib/fast-info.ts';
import { kstClock } from '@/lib/subway-notice.ts';
import PlatformView from './PlatformView.tsx';
import LineSheet from './LineSheet.tsx';
import RouteMapSheet from './RouteMapSheet.tsx';
import ExpressNext from './ExpressNext.tsx';
import { asTrain, useLineView, type LineView } from './useLineView.ts';
import { justPassed, passedMine, PASSED_AT } from '@/lib/subway-motion.ts';
import { leftRow, pastMine, signSpot } from '@/lib/subway-sign.ts';
import { isExpressKind, isExpressStop } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherText } from '@/lib/weather.ts';

const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const; // line icons: one stroke everywhere, 22 in the header buttons
const REFRESH_MS = 15_000; // the API's rows change every ~15-20 s; the server caches 10 s
const NEAR = 'near'; // key of the "가까운 역" chip: the closest station
const NEAR_WALK_M = 2000; // a searched station farther than this gets no walk estimate
const EXPRESS_KEY = 'tayou.subway.expressOnly';
const DIR_KEY = 'tayou.subway.dir'; // "station|line" → the 방면 (updn) last opened there
const readDirs = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(DIR_KEY) ?? '{}'); } catch { return {}; } };

/** 상행·내선 trains run right (the lower lane, the right column), 하행·외선 left: the way the stations beside mine are drawn. */
const toRight = (updn: string) => updn === '상행' || updn === '내선';
/** The station a train is at or has left, by its row (2호선's rows start over after mine). */
const rowName = (v: LineView, i: number) => v.rows[i] ?? (v.loop ? v.rows[i - v.rows.length] : undefined) ?? '';
const asOf = (d: Date, lang: Lang) => d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export default function Subway() {
  const lang = useLang();
  const tr = useT(); // `t` is a train in this file
  const router = useRouter();
  const favs = useSubwayFavorites();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const geo = useGeo();
  const [near, setNear] = useState<SubwayStation[] | null>(null);
  const [selKey, setSelKey] = useState<string | null>(null); // NEAR | near:{name} | fav:{name} | pick:{name}
  const [picked, setPicked] = useState<SubwayStation | null>(null);
  const [alias, setAlias] = useState<string | null>(null);
  const [walk, setWalk] = useState(false);
  const [lineId, setLineId] = useState<string | null>(null);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[]>([]);
  const [form, setForm] = useState<{ dir: SubwayDirection } & ({ kind: 'last'; last: LastTrain; week: 1 | 2 | 3 } | { kind: 'first'; first: { time: string; dest: string }; week: 1 | 2 | 3 } | { kind: 'arrival'; once?: boolean }) | null>(null);
  const [kinds, setKinds] = useState<SubwayDirection | null>(null); // 알림 받기 sheet for this 방면
  const [flash, setFlash] = useState<string | null>(null);
  const [ride, setRide] = useState<Ride | null | undefined>(undefined); // the train I'm on (하차 알림; undefined = not known yet)
  const [rideForm, setRideForm] = useState<{ dir: SubwayDirection; train: SubwayTrain; from?: string } | null>(null); // from: where a train that already left is now
  const [stopsFor, setStopsFor] = useState<{ dir: SubwayDirection; train: SubwayTrain } | null>(null); // 급행 정차역 시트
  const [rideParam, setRideParam] = useState<{ no: string; line: string | null; updn: string | null } | null>(null); // ?ride=<train no>&line&updn from an arrival push
  const [mapOpen, setMapOpen] = useState(false); // 전체 노선도
  const [lineSheet, setLineSheet] = useState<string | null>(null); // updn of the direction whose 노선 보기 is open
  const [menu, setMenu] = useState<'station' | 'more' | null>(null); // the header's two sheets
  const [pick, setPick] = useState<string | null>(null); // the train tapped (its key in the shown 방면); null = the first one
  const [exOnly, setExOnly] = useState(false); // "급행만", remembered on this device
  useEffect(() => { try { setExOnly(localStorage.getItem(EXPRESS_KEY) === '1'); } catch { /* private mode */ } }, []);
  const toggleExpress = () => { const v = !exOnly; setExOnly(v); buzz(); try { localStorage.setItem(EXPRESS_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

  useEffect(() => {
    loadMe().then(u => {
      startTransition(() => setMe(u)); // transitions: held while the screen slides in (PageTransition.tsx)
      if (u) { loadSubwayAlerts().then(setSubAlerts); fetch('/api/subway/rides').then(r => r.json()).then(d => setRide(d.ride ?? null), () => {}); }
    });
    saveMode('subway');
    const q = new URLSearchParams(location.search), no = q.get('ride');
    setRideParam(no ? { no, line: q.get('line'), updn: q.get('updn') } : null);
  }, []);
  // /subway?station=강남 (from the map): open that station; nothing else loads until it's known (saves arrival calls).
  const [urlName, setUrlName] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const n = new URLSearchParams(location.search).get('station');
    setUrlName(n);
    if (!n) return;
    fetch(`/api/subway/stations/search?q=${encodeURIComponent(n)}`).then(r => r.json())
      .then(d => {
        const s: SubwayStation | undefined = d.stations?.find((x: SubwayStation) => x.name === n);
        startTransition(() => { if (s) { setPicked(s); setSelKey(`pick:${s.name}`); } else setUrlName(null); });
      }, () => setUrlName(null));
  }, []);
  const waitUrl = urlName === undefined || (!!urlName && !selKey);
  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p); // shared CDN cache; re-sorted by the real position
    fetch(`/api/subway/stations?near=${q.lng},${q.lat}`).then(r => r.json())
      .then(d => startTransition(() => setNear(byDistance(p, (d.stations ?? []) as SubwayStation[]))), () => setNear([]));
  }, [geo.pos]);

  const key = selKey ?? (me && favs?.length ? `fav:${favs[0].name}` : NEAR);
  const nearMode = key === NEAR || key.startsWith('near:');
  const sel: SubwayStation | null | undefined = waitUrl || ((me === undefined || favs === null) && !selKey) ? undefined
    : key === NEAR ? near?.[0]
    : key.startsWith('near:') ? near?.find(s => `near:${s.name}` === key)
    : key.startsWith('pick:') ? picked
    : favs?.find(f => `fav:${f.name}` === key);
  const fav = sel ? favs?.find(f => f.name === sel.name) : undefined;
  const dist = sel ? sel.dist ?? (geo.pos ? distM(geo.pos, sel) : undefined) : undefined;
  const walkMin = fav?.walkMin ?? (dist !== undefined && dist <= NEAR_WALK_M ? walkMinFromDist(dist, true) : null);
  const walkGuess = !fav?.walkMin && walkMin !== null;

  const arr = useSubwayArrivals(sel?.name ?? null);
  const placeKey = sel ? `subway_station:${sel.name}` : null;
  const place = usePlace(placeKey); // 길 위 제보·이야기: the ticker, chips and this station's lists
  const [writing, setWriting] = useState(false);
  const my = useMyPlaces(writing); // only for the write sheet
  const [report, setReport] = useState<string | null | undefined>(undefined); // 📣 제보 sheet: the direction's target id
  const talkRef = useRef<HTMLDivElement>(null), [talkOpen, setTalkOpen] = useState(false); // 제보와 이야기, folded
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 1000); return () => clearInterval(t); }, []);
  useEffect(() => { setLineId(null); setPick(null); setAlias(null); setLineSheet(null); if (sel) recordOpen(`subway:${sel.name}`, kstNow(new Date())); }, [sel?.name]); // eslint-disable-line react-hooks/exhaustive-deps -- once per station

  // only a station I picked, not the one the screen opened by itself
  useEffect(() => { if (sel && selKey && selKey !== NEAR) saveSeen({ key: `station:${sel.name}`, kind: 'station', name: sel.name, href: `/subway?station=${encodeURIComponent(sel.name)}` }); }, [sel?.name, selKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (k: string) => { setSelKey(k); buzz(); };
  const openReport = (target: string | null) => (me === null ? requestLogin(tr('subway.login.report')) : setReport(target));
  const st = (s: string) => statusText(s, tr, n => stationName(n, lang));
  // The station's lines that sent no trains (after the last train, mostly): kept as chips that show the first trains.
  const offIds = sel && arr.lines ? [...new Set(sel.lines.map(lineIdOf))].filter((id): id is string => !!id && !arr.lines!.some(l => l.id === id)) : [];
  const offId = lineId && offIds.includes(lineId) ? lineId : arr.lines?.length === 0 ? offIds[0] ?? null : null;
  const line: SubwayLine | undefined = offId ? undefined : arr.lines?.find(l => l.id === lineId) ?? arr.lines?.[0];
  const reportTargets = (arr.lines ?? []).flatMap(l => l.directions.map(d => ({ id: `${l.id}:${d.updn}`, name: `${l.name} ${d.heading}`.slice(0, 20) })));
  // One 방면 on screen at a time, remembered per station and line on this device.
  const dirKey = sel && line ? `${sel.name}|${line.id}` : '';
  const [dirPick, setDirPick] = useState<string | null>(null);
  useEffect(() => { setDirPick(dirKey ? readDirs()[dirKey] ?? null : null); }, [dirKey]);
  const dir = line?.directions.find(d => d.updn === dirPick) ?? line?.directions[0];
  const pickTrain = (d: SubwayDirection, k: string) => {
    setPick(k); setDirPick(d.updn); buzz();
    try { localStorage.setItem(DIR_KEY, JSON.stringify({ ...readDirs(), [dirKey]: d.updn })); } catch { /* private mode */ }
  };
  const weather = useWeather(sel);
  const city = useCity(cityQuery(sel ? { name: sel.name } : null));
  const [cityOpen, setCityOpen] = useState(false);
  // Both directions' train positions (the line sheet's feed, 5 s): the panel draws them, the columns say how far they are.
  const posId = line?.timetable ? '' : line?.id ?? ''; // timetable lines have no position feed
  const dirR = line?.directions.find(d => toRight(d.updn)), dirL = line?.directions.find(d => !toRight(d.updn));
  const feedR = useLineView(posId, sel?.name ?? '', dirR?.updn ?? ''), feedL = useLineView(posId, sel?.name ?? '', dirL?.updn ?? '');
  const feedOf = (d: SubwayDirection) => (toRight(d.updn) ? feedR : feedL);
  const lasts = useLastTrains(sel?.name ?? null, line);
  const fast = useFastExits(sel?.name ?? null);
  const fastSplit = line ? fastForCards(line.directions.map(d => ({ heading: d.heading, dests: d.trains.map(t => t.dest) })),
    fast.exits.filter(f => f.line === line.name), fast.transfers.filter(f => f.line === line.name)) : null;
  const notices = useNotices(sel?.name ?? null, arr.at?.getTime());

  const onLast = (d: SubwayDirection) => {
    const l = lasts[d.updn];
    if (!l?.last || !line || !sel) return;
    if (!me) return requestLogin(tr('subway.login.last'));
    if (hasAlert(d, 'last')) return notify(tr('subway.hasLast'));
    setForm({ dir: d, kind: 'last', last: l.last, week: l.week });
  };
  const onFirst = (d: SubwayDirection) => {
    const l = lasts[d.updn];
    if (!l?.last?.first || !line || !sel) return;
    if (!me) return requestLogin(tr('subway.login.first'));
    if (hasAlert(d, 'first')) return notify(tr('subway.hasFirst'));
    setForm({ dir: d, kind: 'first', first: l.last.first, week: l.week });
  };
  const onArrival = (d: SubwayDirection, once = false) => (me ? setForm({ dir: d, kind: 'arrival', once }) : requestLogin(tr('subway.login.arrival')));

  const onRide = (d: SubwayDirection, t: SubwayTrain) => (me ? setRideForm({ dir: d, train: t }) : requestLogin(tr('subway.login.ride')));
  // An arrival push names its train: open the 하차 picker for it once it's on screen (switching to its line).
  useEffect(() => {
    if (!rideParam || !me || !arr.lines) return;
    for (const l of arr.lines) for (const d of l.directions) {
      const t = d.trains.find(x => x.no === rideParam.no);
      if (t) {
        setLineId(l.id); setDirPick(d.updn); // stored too: the line switch re-reads the remembered 방면
        try { localStorage.setItem(DIR_KEY, JSON.stringify({ ...readDirs(), [`${sel?.name}|${l.id}`]: d.updn })); } catch { /* private mode */ }
        setRideForm({ dir: d, train: t }); setRideParam(null); return;
      }
    }
    // Already left (tapped after boarding): its line's position feed still has it. Newer pushes name the line and direction.
    const l = arr.lines.find(x => x.id === rideParam.line), d = l?.directions.find(x => x.updn === rideParam.updn);
    if (!l || !d || !POSITION_LINES[l.id]) return setRideParam(null);
    if (line?.id !== l.id || dir?.updn !== d.updn) {
      setLineId(l.id); setDirPick(d.updn);
      try { localStorage.setItem(DIR_KEY, JSON.stringify({ ...readDirs(), [`${sel?.name}|${l.id}`]: d.updn })); } catch { /* private mode */ }
      return; // runs again once that line's feed is in
    }
    const feed = feedOf(d), view = feed.view;
    if (!view) return;
    const lt = view.trains.find(x => x.no === rideParam.no);
    if (lt) {
      const p = feed.place(lt, Date.now()), at = rowName(view, Math.floor(p));
      setRideForm({ dir: d, train: asTrain(lt, at), from: pastMine(view, p) >= PASSED_AT ? at : undefined });
    }
    setRideParam(null);
  }, [rideParam, me, arr.lines, line?.id, dir?.updn, feedR.view, feedL.view]); // eslint-disable-line react-hooks/exhaustive-deps -- arr.lines changes with the station
  const cancelRide = async () => { await fetch('/api/subway/rides', { method: 'DELETE' }).catch(() => null); setRide(null); buzz(); };

  const hasAlert = (d: SubwayDirection, kind: 'last' | 'first' | 'arrival' | 'once') =>
    !!sel && !!line && subAlerts.some(a => (kind === 'once' ? !!a.once_on && subwayStatusOf(a) === 'watching' : a.kind === kind && !a.once_on) && a.name === sel.name && a.line_id === line.id && a.updn === d.updn);
  /** A direction's trains as the panel and its column show them. pts: the position feed's; rows: the arrival rows still worth showing —
   *  no refresh for 10 min = stale, and the 도착 row outlives the train, so it goes once the position feed has it past here. */
  const sideOf = (d: SubwayDirection) => {
    const { view, place } = feedOf(d);
    const pts = view ? view.trains.map(t => {
      const row = place(t, now);
      return { t, row, p: leftRow(t, view.mine + pastMine(view, row), view.mine, PASSED_AT), spot: signSpot(t.leg, t.st, row, view, now) };
    }) : [];
    const gone = view ? passedMine(pts, view.mine) : [];
    const all = d.trains.map((t, i) => ({ t, key: t.no || `#${i}`, s: secondsLeft(t, now), spot: pts.find(x => t.no && x.t.no === t.no)?.spot }))
      .filter(r => !r.s.stale && !(r.t.no && (r.t.arriving || (r.t.stops ?? 9) <= 1) && gone.includes(r.t.no)));
    const rows = exView ? all.filter(r => isExpressKind(r.t.kind)) : all;
    // 방금 떠난 열차: the position feed has it 1–2 stations on; 탔어요 still works by its number.
    const jp = view && POSITION_LINES[line!.id] ? justPassed(pts, view.mine) : null;
    const at = jp ? Math.floor(pts.find(x => x.t === jp.t)!.row) : 0;
    const left = jp && ride?.trainNo !== jp.t.no ? { t: asTrain(jp.t, rowName(view!, at)), at: rowName(view!, at), next: rowName(view!, at + 1) } : null; // next: what the train's own screen shows
    // Until the position feed is in (or while it's down), the arrival rows say how far off a train is.
    // It also has none for a train it counts as the other way (6호선 응암순환).
    const seen: SignTrain[] = pts.map(({ t, spot }) => ({ key: t.no, ...spot, express: t.express || t.itx }));
    const trains = line!.timetable || seen.some(x => x.rel <= 0 && x.rel > -4) ? seen : [...seen, ...all.filter(r => !seen.some(x => x.key === r.key)).flatMap(({ t, key }): SignTrain[] => {
        const pos = trackPos(t, now);
        const state = t.status === '진입 중' ? '진입' as const : t.status === '도착' ? '도착' as const : null;
        return pos === null ? [] : [{ key, rel: state === '도착' ? 0 : state ? -0.25 : -Math.max(0.55, pos), state, moving: state !== '도착', express: isExpressKind(t.kind) }];
      })];
    return { d, rows, left, lane: { view, heading: d.heading, trains } satisfies SignLane };
  };
  type Row = ReturnType<typeof sideOf>['rows'][number];
  const exHere = !!sel && !!line && isExpressStop(expressJson, line.id, sel.name) === true; // express trains stop here (listed lines only)
  const exView = exHere && exOnly;
  // The columns: left-running trains on the left, as on the panel (a line's extra directions follow).
  const sides = line ? [...line.directions].sort((a, b) => Number(toRight(a.updn)) - Number(toRight(b.updn))).map(sideOf) : [];
  const cur = sides.find(x => x.d === dir);
  const goneOn = !!pick && cur?.left?.t.no === pick; // 방금 떠난 열차 is the one picked
  const on = goneOn ? null : cur?.rows.find(r => r.key === pick) ?? cur?.rows[0] ?? null;
  const pickedKey = goneOn ? pick! : on?.key;

  /** 도착 · 곧 도착 · 3분: the position feed's word first, it knows the train is in before the arrival row does. */
  const timeOf = ({ t, s, spot }: Row): string => (spot ? spot.state === '도착' : t.status === '도착') ? st('도착')
    : s.sec === null ? st(t.status) : s.sec < 60 ? st('곧 도착') : tr(s.estimated ? 'subway.minAbout' : 'subway.min', { n: Math.round(s.sec / 60) });
  const whereOf = ({ t, s, spot }: Row) => {
    if (spot?.state === '도착' || (!spot && t.status === '도착')) return tr('subway.sign.here');
    if (spot?.state === '진입' || (!spot && t.status === '진입 중')) return tr('subway.sign.coming');
    const n = spot ? Math.ceil(-spot.rel - 0.02) : t.stops;
    return n && n > 0 ? tr('subway.st.away', { n }) : st(statusNow(t, s.sec));
  };
  const kindOf = (t: SubwayTrain) => (
    <>
      {t.kind && t.kind !== '일반' && <em className="sw-ex">{kindText(t.kind, tr)}</em>}
      {t.last && <em className="sw-last">{tr('subway.last')}</em>}
    </>
  );
  // Nothing picked: the first train still catchable on foot decides (다음 열차 기준 when it isn't the first). A picked one: that train.
  const v = walkMin === null || !cur || goneOn ? null : (pick && on ? [on] : cur.rows).map(({ t, s }) => {
    const band = s.sec !== null ? etaBand(s.sec, null) : null;
    return band && { t, v: verdict(band, walkMin * 60, t.stops) };
  }).find(x => x && (x.v.kind !== 'missed' || !!pick));
  const column = ({ d, rows, left }: (typeof sides)[number]) => {
    const name = stationName(d.heading, lang), toward = tr('subway.toward', { name }), right = toRight(d.updn);
    const pressed = (k: string) => d === dir && k === pickedKey;
    return (
      <div key={d.updn + d.heading} className="sw-col" role="group" aria-label={toward}>
        <h2>{!right && <ChevronLeft {...IC} />}<span>{toward}</span>{right && <ChevronRight {...IC} />}</h2>
        {rows.map((r, i) => i ? (
          <button key={r.key} type="button" className="sw-nx" aria-pressed={pressed(r.key)} onClick={() => pickTrain(d, r.key)}>
            <b>{timeOf(r)}</b><span>{stationName(r.t.dest, lang)}</span>{kindOf(r.t)}
          </button>
        ) : (
          <button key={r.key} type="button" className="sw-one" aria-pressed={pressed(r.key)} onClick={() => pickTrain(d, r.key)}>
            <BigTime text={timeOf(r)} /><b>{tr('subway.bound', { name: stationName(r.t.dest, lang) })}</b>
            <small>{kindOf(r.t)}<span>{whereOf(r)}</span></small>
          </button>
        ))}
        {!rows.length && (exView ? <ExpressNext lineId={line!.id} station={sel!.name} updn={d.updn} /> : <p className="sw-none">{tr('subway.noTrains')}</p>)}
        {left && (
          <button type="button" className="sw-nx gone" aria-pressed={pressed(left.t.no)} onClick={() => pickTrain(d, left.t.no)}>
            <b>{tr('subway.sign.left')}</b><span>{stationName(left.t.dest, lang)}</span>{kindOf(left.t)}
          </button>
        )}
        {chipsFor(place.groups ?? [], `${line!.id}:${d.updn}`).map(c => <span key={c.text} className={`rp-chip ${c.tone}`}>{c.text}</span>)}
      </div>
    );
  };
  /** The two directions compared: 막차, 첫차, the doors nearest each way out. */
  const pair = sides.length > 0 && sides.length <= 2 ? sides : [];
  const compare = (label: string, icon: ReactNode, val: (d: SubwayDirection) => string | undefined) => {
    const [a, z] = pair.map(x => val(x.d));
    if (!a && !z) return null;
    return pair.length === 1 ? <div className="sw-vs one" key={label}><span>{icon}{label}</span><b>{a}</b></div>
      : <div className="sw-vs" key={label}><b>{a ?? '–'}</b><span>{icon}{label}</span><b>{z ?? '–'}</b></div>;
  };
  const cardOf = (d: SubwayDirection) => fastSplit?.cards[line!.directions.indexOf(d)];
  const doorsText = (rs: { car: number; door: number }[] | undefined) => { const ds = uniq((rs ?? []).map(doorOf)); return ds.length ? `${ds.slice(0, 2).join(', ')}${ds.length > 2 ? ` ${tr('subway.sign.etc')}` : ''}` : undefined; };
  const toLines = uniq(pair.flatMap(x => cardOf(x.d)?.transfers.map(r => r.toLine) ?? [])); // three or more: the fold below lists them
  const card = dir && cardOf(dir);
  const ticks = incidentTicks(city, now);
  const talk = (place.groups?.length ?? 0) + (place.posts?.length ?? 0);
  const toilet = fast.toilets.find(x => x.inside && x.floor !== null) ?? fast.toilets.find(x => x.floor !== null);
  const reportHere = () => openReport(line && dir ? `${line.id}:${dir.updn}` : null);
  const [, title, bracket] = /^(.+?)(?:\((.+)\))?$/.exec(sel ? stationLabel(sel.name, lang) : tr('subway.title'))!; // 잠실역 (송파구청): the bracket small
  const canRide = !!line && !!POSITION_LINES[line.id];

  return (
    <div className="page sw">
      <header className="sw-hd">
        <Link className="sw-ib" href="/" aria-label={tr('subway.sign.home')}><ChevronLeft size={22} aria-hidden /></Link>
        {sel && alias !== null ? (
          <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameSubwayFavorite(sel, alias); setAlias(null); }}>
            <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder={tr('subway.aliasPh')}
              aria-label={tr('subway.aliasLabel', { name: stationLabel(sel.name, lang) })} enterKeyHint="done" />
            <button className="btn">{tr('alerts.save')}</button>
            <button type="button" className="btn ghost" onClick={() => setAlias(null)}>{tr('alerts.cancel')}</button>
          </form>
        ) : (
          <>
            <h1>
              <button type="button" onClick={() => { setMenu('station'); buzz(); }} aria-haspopup="dialog">
                <span>{title}{(fav?.alias || bracket) && <small>{fav?.alias || bracket}</small>}</span><ChevronDown size={18} aria-hidden />
              </button>
            </h1>
            {sel && (
              <button type="button" className={`sw-ib${fav ? ' on' : ''}`} aria-pressed={!!fav} aria-label={tr('bus.my.fav')} onClick={() => {
                if (fav && key.startsWith('fav:')) { setPicked(sel); setSelKey(`pick:${sel.name}`); } // unsaving keeps the station on screen
                toggleSubwayFavorite(sel); buzz();
              }}><Star size={22} strokeWidth={1.75} aria-hidden /></button>
            )}
            <button type="button" className="sw-ib" aria-label={tr('subway.sign.more')} aria-haspopup="dialog" onClick={() => { setMenu('more'); buzz(); }}><Ellipsis size={22} aria-hidden /></button>
          </>
        )}
      </header>

      {ride === null && <AfterRideAsk mode="subway" riding={false} />}
      {ride && (
        <div className="card ride-banner" role="status">
          <span className="grow"><TrainFront {...IC} /> {rich(tr('subway.ride.getOff', { dest: stationName(ride.destName, lang) }))} <span className="muted">· {tr('subway.ride.info', { line: lineName(LINES[ride.lineId]?.name ?? '', lang), no: ride.trainNo, before: tr(SUB_BEFORE_KEY[ride.before]) })}</span></span>
          <button className="pill tap-pill" onClick={cancelRide}>{tr('subway.ride.stop')}</button>
        </div>
      )}

      {nearMode && !sel && !waitUrl && (
        geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}><MapPin {...IC} size={16} /> {tr('subway.allowGeo')}</button>
        : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton sw-skel" />
        : <div className="card empty"><p>{tr(near?.length === 0 ? 'subway.none2km' : 'subway.noGeo')}</p><Link className="btn" href="/map?find=1">{tr('subway.findByName')}</Link></div>
      )}
      {(sel === undefined || (sel && !arr.lines && !arr.error)) && !(nearMode && !sel && !waitUrl) && <div className="skeleton sw-skel" />}

      {sel && (
        <>
          {arr.error && <div className="card"><p className="error" style={{ margin: 0 }}>{arr.error}</p></div>}
          {arr.realtime === false && <div className="card"><p className="muted" style={{ margin: 0 }}>{tr('subway.noRealtime')}</p></div>}
          {arr.lines?.length === 0 && arr.realtime !== false && !offId && <div className="card"><p className="muted" style={{ margin: 0 }}>{tr('subway.noneHere')}</p></div>}
          {(line || offId) && (
            <SubwaySign key={`${sel.name}|${line?.id ?? offId}`} color={line?.color ?? LINES[offId!].color} station={sel.name} plain={!line || !!line.timetable} picked={pickedKey}
              left={laneOf(sides, false)} right={laneOf(sides, true)}>
              {(arr.lines ?? []).map(l => <LineTab key={l.id} name={l.name} color={l.color} on={l === line} onPick={() => { setLineId(l.id); setPick(null); buzz(); }} />)}
              {offIds.map(id => <LineTab key={id} name={LINES[id].name} color={LINES[id].color} on={id === offId} off onPick={() => { setLineId(id); setPick(null); buzz(); }} />)}
            </SubwaySign>
          )}
          <NoticeBanners notices={notices} line={line?.name} tr={tr} lang={lang} />
          {line?.timetable && <p className="sw-note">{tr('subway.ttNote')}</p>}
          {exHere && <button type="button" className="sw-only" aria-pressed={exOnly} onClick={toggleExpress}><span>{tr('subway.exOnly')}</span></button>}
          {line && <div className={`sw-two${sides.length === 1 ? ' one' : ''}`}>{sides.map(column)}</div>}
          {offId && <OffLine key={offId} station={sel.name} id={offId} />}

          {line && dir && on && isExpressKind(on.t.kind) && isExpressStop(expressJson, line.id, sel.name) !== null && (
            <button type="button" className="sw-row" onClick={() => { setStopsFor({ dir, train: on.t }); buzz(); }}><b>{tr('subway.stopsAria', { dest: stationName(on.t.dest, lang), kind: kindText(on.t.kind, tr) })}</b><ChevronRight {...IC} /></button>
          )}
          {pair.length > 0 && (
            <div className="sw-cmp">
              {compare(tr('subway.last'), <Moon {...IC} />, d => { const l = lasts[d.updn]?.last; return l ? clockText(l.time) : undefined; })}
              {compare(tr('subway.first'), <Sunrise {...IC} />, d => { const f = lasts[d.updn]?.last?.first; return f ? clockText(f.time) : undefined; })}
              {compare(tr('subway.sign.elevDoor'), null, d => doorsText(cardOf(d)?.exits.filter(r => r.facility === FACILITIES[0])))}
              {compare(tr('subway.sign.escDoor'), null, d => doorsText(cardOf(d)?.exits.filter(r => r.facility === FACILITIES[1])))}
              {toLines.length <= 2 && toLines.map(to => compare(tr('subway.sign.xferDoor', { line: lineName(to, lang) }), null, d => doorsText(cardOf(d)?.transfers.filter(r => r.toLine === to))))}
            </div>
          )}

          {!!(ticks.length || talk) && <PlaceTicker groups={place.groups} posts={place.posts} acc={ticks} onAcc={() => setCityOpen(true)} onOpen={() => { setTalkOpen(true); requestAnimationFrame(() => talkRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }} onReport={reportHere} />}
          <div className="sw-rows">
            {!!(card?.exits.length || card?.transfers.length || fastSplit?.rest.exits.length || fastSplit?.rest.transfers.length) && (
              <Fold label={tr('subway.fast.title')}>
                {card && dir && <FastLines set={card} station={sel.name} hint bare plat={{ line: line!.name, color: line!.color, heading: dir.heading }} />}
                {fastSplit && <FastRest set={fastSplit.rest} station={sel.name} />}
              </Fold>
            )}
            {!!(fast.escalators.exits.length || fast.escalators.inside.length) && (
              <Fold key={`e${sel.name}`} label={tr('subway.esc.title')} value={fast.escalators.exits.length ? tr('subway.esc.exitCount', { n: fast.escalators.exits.length }) : tr('subway.esc.insideOnly')}>
                <StationEscalators data={fast.escalators} station={sel.name} line={line?.name} />
              </Fold>
            )}
            {fast.toilets.length > 0 && (
              <Fold key={`t${sel.name}`} label={tr('subway.toilet.title')} value={toilet ? `${tr(toilet.under ? 'subway.toilet.under' : 'subway.toilet.above', { n: toilet.floor! })}` : tr('subway.sign.places', { n: fast.toilets.length })}>
                <StationToilets list={fast.toilets} line={line?.name} />
              </Fold>
            )}
            {fast.lockers.length > 0 && (
              <Fold key={`l${sel.name}`} label={tr('subway.locker.title')} value={tr('subway.sign.places', { n: fast.lockers.length })}>
                <StationLockers list={fast.lockers} line={line?.name} />
              </Fold>
            )}
            {(weather || city?.place?.congest) && (
              <button type="button" className="sw-row" disabled={!city?.place?.congest} onClick={() => setCityOpen(true)}>
                <span>{tr('subway.sign.around')}</span>
                <b>{[weather && weatherText(weather, tr), city?.place?.congest && congestName(city.place.congest, tr)].filter(Boolean).join(' · ')}<small>{[weather && tr('subway.kma'), city?.place?.congest && tr('home.city.src')].filter(Boolean).join(' · ')}</small></b>
                {city?.place?.congest && <ChevronRight {...IC} />}
              </button>
            )}
            <div ref={talkRef}>
              <Fold label={tr('subway.sign.talk')} value={!place.groups ? '' : talk ? tr('subway.sign.count', { n: talk }) : tr('subway.sign.none')} open={talkOpen} onToggle={setTalkOpen}>
                <div className="section-title"><span>{tr('subway.reports', { name: stationLabel(sel.name, lang) })}</span>
                  <button className="link-btn" onClick={reportHere}><Megaphone size={14} aria-hidden /> {tr('subway.report')}</button></div>
                {place.groups ? <ReportList groups={place.groups} targets={reportTargets} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
                <div className="section-title"><span>{tr('subway.stories', { name: stationLabel(sel.name, lang) })}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span>
                  <button className="link-btn" onClick={() => (me === null ? requestLogin(tr('subway.login.write')) : setWriting(true))}><PenLine size={14} aria-hidden /> {tr('subway.write')}</button></div>
                {place.posts ? <PostList posts={place.posts} showPlace={false} more={!!place.posts.length && <a className="cm-more" href="/town">{tr('subway.moreTown')}</a>} />
                  : <div className="skeleton card-skel" />}
              </Fold>
            </div>
          </div>
          {arr.at && (
            <button className="refresh" onClick={() => { arr.refresh(); buzz(); }}>
              {tr('subway.asOf', { time: asOf(arr.at, lang) })}
            </button>
          )}
        </>
      )}

      {(flash || (line && dir && (!line.noAlerts || canRide))) && (
        <div className="sw-foot">
          {flash && <div className="flash" role="status">✓ {flash}</div>}
          {line && dir && (!line.noAlerts || canRide) && (
            <div className="sw-bar">
              <p>
                <b><span>{tr('subway.toward', { name: stationName(dir.heading, lang) })}</span> {goneOn ? tr('subway.sign.left') : on && timeOf(on)}</b>
                <small className={v && !goneOn ? v.v.kind : undefined}>{goneOn ? (cur!.left!.next ? tr('subway.nextStn', { name: stationName(cur!.left!.next, lang) }) : tr('subway.tellMe'))
                  : v ? `${VERDICT[v.v.kind](v.v, tr)}${v.t !== on?.t ? ` · ${tr('subway.byNext')}` : ''}` : on ? tr('subway.bound', { name: stationName(on.t.dest, lang) }) : ''}</small>
              </p>
              {!line.noAlerts && <button type="button" className="sw-soft" aria-label={tr('subway.alertAria', { dir: stationName(dir.heading, lang) })} onClick={() => (me ? setKinds(dir) : onArrival(dir))}>{tr('subway.sign.getAlert')}</button>}
              {canRide && (goneOn || on?.t.no) && (
                <button type="button" className="sw-cta" aria-label={tr('subway.rideAria', { dest: stationName((goneOn ? cur!.left!.t : on!.t).dest, lang) })}
                  onClick={() => (goneOn ? (me ? setRideForm({ dir, train: cur!.left!.t, from: cur!.left!.at }) : requestLogin(tr('subway.login.ride'))) : onRide(dir, on!.t))}>{tr('subway.onBoard')}</button>
              )}
            </div>
          )}
        </div>
      )}

      {menu === 'station' && (
        <Sheet label={tr('subway.sign.other')} onClose={() => setMenu(null)}>
          <h2>{tr('subway.sign.other')}</h2>
          <button type="button" className="sw-find" onClick={() => goFromSheet(router, '/map?find=1')}><Search {...IC} size={18} /> {tr('subway.findByName')}</button>
          {geo.state === 'prompt' && <Item icon={MapPin} title={tr('subway.allowGeo')} onClick={geo.ask} />}
          {favs?.map(f => <Item key={f.name} icon={Star} title={stationLabel(f.name, lang)} sub={f.alias || tr('bus.my.fav')} on={sel?.name === f.name} onClick={() => { open(`fav:${f.name}`); setMenu(null); }} />)}
          {near?.map((s, i) => <Item key={s.name} icon={MapPin} title={stationLabel(s.name, lang)} sub={`${i ? '' : `${tr('subway.near')} · `}${formatDist(s.dist ?? 0)}`} on={sel?.name === s.name} onClick={() => { open(i ? `near:${s.name}` : NEAR); setMenu(null); }} />)}
          <Item icon={MapIcon} title={tr('subway.sign.mapPick')} onClick={() => { setMenu(null); setMapOpen(true); }} />
        </Sheet>
      )}
      {menu === 'more' && (
        <Sheet label={tr('subway.sign.more')} onClose={() => setMenu(null)}>
          <h2>{sel ? stationLabel(sel.name, lang) : tr('subway.title')}</h2>
          {sel && <Item icon={Footprints} title={tr('subway.sign.walk')} sub={walkMin !== null ? tr(walkGuess ? 'bus.my.walkAbout' : 'bus.my.walk', { n: walkMin }) : tr('bus.my.walkSet')} onClick={() => { setMenu(null); if (fav) setWalk(true); else notify(tr('subway.walkFavOnly')); }} />}
          {line && dir && !line.timetable && <Item icon={TrainFront} title={tr('subway.sign.lineView')} sub={tr('subway.sign.lineViewSub', { line: lineName(line.name, lang) })} onClick={() => { setMenu(null); setLineSheet(dir.updn); }} />}
          {fav && <Item icon={Pencil} title={tr('subway.sign.alias')} sub={fav.alias} onClick={() => { setMenu(null); setAlias(fav.alias ?? ''); }} />}
          {sel && <Item icon={Megaphone} title={tr('subway.sign.report')} onClick={() => { setMenu(null); reportHere(); }} />}
          <Item icon={Bus} title={tr('subway.toBus')} onClick={() => goFromSheet(router, '/buses')} />
        </Sheet>
      )}
      {kinds && sel && line && (() => {
        const l = lasts[kinds.updn]?.last, left = me?.left;
        return (
          <AlertKindSheet label={tr('alerts.kind.title')} title={tr('alerts.kind.title')} sub={`${stationName(sel.name, lang)} · ${tr('alerts.toward', { name: stationName(kinds.heading, lang) })}`}
            options={[
              { key: 'once', icon: Bell, title: tr('alerts.kind.once'), sub: tr('alerts.kind.onceSub'), left: left?.once, on: hasAlert(kinds, 'once') },
              { key: 'arrival', icon: CalendarDays, title: tr('alerts.kind.daily'), sub: tr('alerts.kind.dailySubway'), left: left?.regular, on: hasAlert(kinds, 'arrival') },
              ...(l ? [{ key: 'last', icon: Moon, title: tr('alerts.kind.lastTrain'), sub: tr('alerts.kind.at', { time: clockText(l.time) }), left: left?.subwayLast, on: hasAlert(kinds, 'last') }] : []),
              ...(l?.first ? [{ key: 'first', icon: Sunrise, title: tr('alerts.kind.first'), sub: tr('alerts.kind.at', { time: clockText(l.first.time) }), left: left?.regular, on: hasAlert(kinds, 'first') }] : []),
            ]}
            onPick={k => { const d = kinds; setKinds(null); if (k === 'last') onLast(d); else if (k === 'first') onFirst(d); else onArrival(d, k === 'once'); }}
            onClose={() => setKinds(null)} />
        );
      })()}
      {form && sel && line && (
        <SubwayAlertSheet {...(form.kind === 'last' ? form : { ...form, walkMin })} name={sel.name} line={line} onClose={() => setForm(null)}
          onSaved={say => {
            setForm(null);
            if (say) { setFlash(say); setTimeout(() => setFlash(null), 3000); }
            loadSubwayAlerts().then(setSubAlerts); loadMe().then(setMe, () => {});
          }} />
      )}
      {stopsFor && sel && line && (
        <ExpressStopsSheet name={sel.name} line={line} dir={stopsFor.dir} train={stopsFor.train} onClose={() => setStopsFor(null)}
          onRide={stopsFor.train.no && POSITION_LINES[line.id] ? () => { const f = stopsFor; setStopsFor(null); onRide(f.dir, f.train); } : undefined} />
      )}
      {rideForm && sel && line && (
        <RideSheet name={sel.name} line={line} dir={rideForm.dir} train={rideForm.train} from={rideForm.from} onClose={() => setRideForm(null)}
          onSaved={r => { setRide(r); if (placeKey) rememberRide('subway', { place: placeKey, placeName: stationTitle(sel.name), targetId: `${r.lineId}:${r.updn}`, targetName: `${line.name} ${rideForm.dir.heading}`.slice(0, 20) }); setRideForm(null); setFlash(tr('subway.rideSaved', { name: stationName(r.destName, lang) })); setTimeout(() => setFlash(null), 3000); }} />
      )}
      {report !== undefined && sel && placeKey && (
        <ReportSheet place={placeKey} placeName={stationTitle(sel.name)} mode="subway" target={report}
          targets={reportTargets}
          onClose={() => setReport(undefined)}
          onSaved={() => { setReport(undefined); setFlash(tr('bus.my.reportSent')); setTimeout(() => setFlash(null), 3000); place.reload(true); }} />
      )}
      {writing && sel && placeKey && (
        <WriteSheet places={[{ key: placeKey, name: stationTitle(sel.name), mode: 'subway' }, ...(my ?? []).filter(x => x.key !== placeKey)]} place={placeKey}
          onClose={() => setWriting(false)} onSaved={() => { setWriting(false); setFlash(tr('bus.my.posted')); setTimeout(() => setFlash(null), 3000); place.reload(true); }} />
      )}
      {mapOpen && <RouteMapSheet onClose={() => setMapOpen(false)} />}
      {lineSheet && sel && line && (
        <LineSheet lineId={line.id} color={line.color} station={sel.name} directions={line.directions} updn={lineSheet} onClose={() => setLineSheet(null)} />
      )}
      {cityOpen && city && <CitySheet city={city} bus={false} onClose={() => setCityOpen(false)} />}
      {walk && sel && <WalkSheet label={stationLabel(sel.name, lang)} initial={fav?.walkMin ?? null} onSave={m => setSubwayWalkMin(sel, m)} onClose={() => setWalk(false)} />}
    </div>
  );
}

/** Arrivals at one station, polled while the page is visible. */
function useSubwayArrivals(name: string | null) {
  const tr = useT();
  const empty = { lines: null as SubwayLine[] | null, realtime: undefined as boolean | undefined, error: null as string | null, at: null as Date | null };
  const [state, setState] = useState(empty);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setState(empty);
    if (!name) return;
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/subway/arrivals?name=${encodeURIComponent(name)}`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (r?.ok) startTransition(() => setState({ lines: d.lines, realtime: d.realtime, error: null, at: new Date() }));
      else setState(s => ({ ...s, error: tr(d?.error === 'quota' ? 'err.subwayQuota' : 'subway.loadFail') }));
      return r?.status === 429 || r?.status === 404 ? null : REFRESH_MS; // quota spent or unknown station: stop polling
    });
    return () => { alive = false; stop(); };
  }, [name, tick]); // eslint-disable-line react-hooks/exhaustive-deps -- empty is a constant shape
  return { ...state, refresh: () => setTick(t => t + 1) };
}

/** Today's last train per direction of the shown line (null = no timetable: the 막차 button stays hidden). Fetched once per station and line. */
function useLastTrains(name: string | null, line: SubwayLine | undefined) {
  const [lasts, setLasts] = useState<Record<string, { last: LastTrain | null; week: 1 | 2 | 3 }>>({});
  const dirs = line?.directions.map(d => d.updn).join('|') ?? '';
  useEffect(() => {
    setLasts({});
    if (!name || !line) return;
    let alive = true;
    for (const d of line.directions) {
      fetch(`/api/subway/last?name=${encodeURIComponent(name)}&line=${line.id}&updn=${encodeURIComponent(d.updn)}`)
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
        .then(j => { if (alive && j) setLasts(m => ({ ...m, [d.updn]: { last: j.last, week: j.week } })); });
    }
    return () => { alive = false; };
  }, [name, line?.id, dirs]); // eslint-disable-line react-hooks/exhaustive-deps -- refetch only when the station, line or its directions change
  return lasts;
}

/** A line with no trains on the feed now: its first train each way, so the chip doesn't just vanish at night. */
function OffLine({ station, id }: { station: string; id: string }) {
  const tr = useT();
  const lang = useLang();
  const [firsts, setFirsts] = useState<{ time: string; dest: string }[] | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all((id === '1002' ? ['내선', '외선'] : ['상행', '하행']).map(u =>
      fetch(`/api/subway/last?name=${encodeURIComponent(station)}&line=${id}&updn=${encodeURIComponent(u)}`)
        .then(r => (r.ok ? r.json() : null)).catch(() => null)))
      .then(js => { if (alive) setFirsts(js.flatMap(j => (j?.last?.first ? [j.last.first] : []))); });
    return () => { alive = false; };
  }, [station, id]);
  return (
    <section className="sw-off">
      <p>{tr('subway.offNow')}</p>
      {firsts?.map(f => <p key={f.dest + f.time}><Sunrise {...IC} /> {rich(tr('subway.af.firstTrain', { time: clockText(f.time), dest: stationName(f.dest, lang) }))}</p>)}
    </section>
  );
}

type Side = { d: SubwayDirection; lane: SignLane };
const laneOf = (sides: Side[], right: boolean) => sides.find(x => toRight(x.d.updn) === right)?.lane;

/** "3분" with a big number and a small unit, or a word (도착, 곧 도착). */
function BigTime({ text }: { text: string }) {
  const m = /^(\D*)(\d+)(\D*)$/.exec(text);
  return m ? <strong>{m[1] && <i className="pre">{m[1].trim()}</i>}{m[2]}<i>{m[3]}</i></strong> : <strong className="w">{text}</strong>;
}

/** A line's tab on the panel: "4호선" with a big 4, others by name. */
function LineTab({ name, color, on, off, onPick }: { name: string; color: string; on: boolean; off?: boolean; onPick: () => void }) {
  const lang = useLang();
  const full = lineName(name, lang), n = /^(\d)(호선)$/.exec(full);
  return <button type="button" className={off ? 'off' : undefined} aria-pressed={on} style={{ '--c': color } as CSSProperties} onClick={onPick}><span>{n ? <><em>{n[1]}</em>{n[2]}</> : full}</span></button>;
}

/** A row that opens in place: label, a short answer, the details. */
function Fold({ label, value, children, open, onToggle }: { label: string; value?: string; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const show = open ?? own;
  return (
    <>
      <button type="button" className="sw-row" aria-expanded={show} onClick={() => { (onToggle ?? setOwn)(!show); buzz(); }}><span>{label}</span><b>{value}</b><ChevronDown {...IC} /></button>
      {show && <div className="sw-in">{children}</div>}
    </>
  );
}

/** A row of the header's sheets. */
function Item({ icon: Icon, title, sub, on, onClick }: { icon: LucideIcon; title: string; sub?: string | null; on?: boolean; onClick: () => void }) {
  return <button type="button" className="sw-it" aria-current={on || undefined} onClick={onClick}><Icon size={20} strokeWidth={1.75} aria-hidden /><span><b>{title}</b>{sub && <small>{sub}</small>}</span></button>;
}

type FastRow = Omit<FastExit, 'stn'>;
type TransferRow = Omit<FastTransfer, 'stn'>;
type Fast = { exits: FastRow[]; transfers: TransferRow[]; toilets: Toilet[]; lockers: Locker[]; escalators: EscalatorData };
const NO_ESC: EscalatorData = { exits: [], inside: [] };
const NO_FAST: Fast = { exits: [], transfers: [], toilets: [], lockers: [], escalators: NO_ESC };
const short = (stn: string) => stn.replace(/\(.*\)$/, '');

type StationNotice = { id: string; lines: string[]; updn: string; title: string; body: string; startsAt: number; here: boolean };

/** 지연·무정차 notices on the station's lines; re-read with each arrivals refresh (the API is cached 60 s). */
function useNotices(name: string | null, tick: number | undefined): StationNotice[] {
  const [list, setList] = useState<StationNotice[]>([]);
  useEffect(() => { setList([]); }, [name]);
  useEffect(() => {
    if (!name) return;
    let alive = true;
    fetch(`/api/subway/notices?name=${encodeURIComponent(name)}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(j => { if (alive && j) startTransition(() => setList(j.notices ?? [])); });
    return () => { alive = false; };
  }, [name, tick]);
  return list;
}


/** "△ 2호선 신도림역 열차 지연 안내 · 08:12부터", tap for the full text. This station skipped → red, first. The selected line's go first. */
function NoticeBanners({ notices, line, tr, lang }: { notices: StationNotice[]; line?: string; tr: Tr; lang: Lang }) {
  if (!notices.length) return null;
  const mine = (n: StationNotice) => Number(!!line && n.lines.includes(line));
  const sorted = [...notices].sort((a, b) => Number(b.here) - Number(a.here) || mine(b) - mine(a));
  return (
    <>
      {sorted.map(n => (
        <details key={n.id} className={`notice${n.here ? ' here' : ''}`}>
          <summary>
            <span>{n.here ? <><OctagonX {...IC} /> {tr('subway.notice.skip')} · </> : <><TriangleAlert {...IC} /> </>}{n.title}</span>
            <span className="muted"> · {kstClock(n.startsAt)}{n.updn ? ` · ${updnText(n.updn, tr)}` : ''}{lang !== 'ko' && ` · ${tr('subway.notice.orig')}`}</span>
          </summary>
          {n.body && <p>{n.body}</p>}
        </details>
      ))}
    </>
  );
}

/** 빠른 하차 and 빠른 환승 rows of a station (none until imported). */
function useFastExits(name: string | null): Fast {
  const [fast, setFast] = useState<Fast>(NO_FAST);
  useEffect(() => {
    setFast(NO_FAST);
    if (!name) return;
    let alive = true;
    fetch(`/api/subway/fast?name=${encodeURIComponent(name)}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(j => { if (alive && j) startTransition(() => setFast({ exits: j.exits ?? [], transfers: j.transfers ?? [], toilets: j.toilets ?? [], lockers: j.lockers ?? [], escalators: j.escalators ?? NO_ESC })); });
    return () => { alive = false; };
  }, [name]);
  return fast;
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const doorOf = (r: { car: number; door: number }) => `${r.car}-${r.door}`;
const TOWARD = ' toward';
const groupOf = (r: TransferRow) => (r.toward ? TOWARD : r.end);
const endTitle = (e: string, station: string, tr: Tr, lang: Lang) => (!e ? tr('subway.fast.noDir') : matchKey(e) === matchKey(station) ? tr('subway.fast.endsHere')
  : tr('subway.fast.boundTrains', { name: short(stationName(e, lang)) }));

/** "엘리베이터 5-1 · 에스컬레이터 9-2, 9-3 · 계단 1-1, 10-4": car-door nearest each way out when getting off here, then the
 *  doors nearest the transfer passage, lines sharing the same doors on one row. Split by 종착역 only when the card has several. */
function FastLines({ set, station, hint, bare, plat }: { set: FastSet; station: string; hint?: boolean; bare?: boolean; plat?: { line: string; color: string; heading: string } }) {
  const tr = useT();
  const lang = useLang();
  if (!set.exits.length && !set.transfers.length) return null;
  const ends = uniq(set.transfers.map(groupOf)); // line 2 rows (toward) are one group: their 종착역명 isn't a terminus
  const first = set.exits[0] ?? set.transfers[0];
  return (
    <div className="fast-in">
      {!bare && <div className="fast-h">{tr('subway.fast.title')}</div>}
      {plat && <PlatformView set={set} {...plat} />}
      {FACILITIES.map(f => {
        const doors = uniq(set.exits.filter(r => r.facility === f).map(doorOf));
        return doors.length ? (
          <div className="fast-row" key={f}>
            <span className="fast-k">{tr(FACILITY_KEY[f])}</span>
            <span className="fast-v"><b>{doors.join(', ')}</b></span>
          </div>
        ) : null;
      })}
      {ends.map(e => {
        const here = set.transfers.filter(r => groupOf(r) === e);
        const keys = uniq(here.map(r => `${r.toLine}|${r.toNext}`));
        const doorsOf = (k: string) => uniq(here.filter(r => `${r.toLine}|${r.toNext}` === k).map(doorOf)).join(', ');
        return (
          <div className={`fast-row${set.exits.length ? ' fast-sep' : ''}`} key={`t${e}`}>
            <span className="fast-k">{tr('subway.fast.transfer')}</span>
            <span className="fast-v fast-tr">
              {uniq(keys.map(doorsOf)).map(d => {
                const ks = keys.filter(k => doorsOf(k) === d);
                // a line whose every 방면 uses these doors is named once, else "4호선 회현 방면"
                const names = uniq(ks.map(k => {
                  const [to, next] = k.split('|');
                  const line = lineName(to, lang);
                  return keys.filter(x => x.startsWith(`${to}|`)).every(x => ks.includes(x)) || !next ? line : `${line} ${tr('subway.toward', { name: short(stationName(next, lang)) })}`;
                }));
                return <span key={d}><b>{d}</b> {names.join(' · ')}</span>;
              })}
              {ends.length > 1 && e !== TOWARD && <span className="muted">{tr('subway.fast.when', { end: endTitle(e, station, tr, lang) })}</span>}
            </span>
          </div>
        );
      })}
      {hint && first && <div className="fast-hint">{tr('subway.fast.hint', { door: doorOf(first), car: first.car, d: first.door })}</div>}
    </div>
  );
}

/** Rows no card took (no train that way right now, unnamed 종착역): below the cards, grouped like before. */
function FastRest({ set, station }: { set: FastSet; station: string }) {
  const tr = useT();
  const lang = useLang();
  if (!set.exits.length && !set.transfers.length) return null;
  return (
    <div className="card fast-rest">
      <div className="fast-rest-h">{tr('subway.fast.rest')}</div>
      {uniq(set.exits.map(r => r.toward)).map(t => (
        <div className="fast-dir" key={t}>
          <b>{tr('subway.fast.towardTrains', { name: stationName(t, lang) })}</b>
          <FastLines set={{ exits: set.exits.filter(r => r.toward === t), transfers: [] }} station={station} bare />
        </div>
      ))}
      {uniq(set.transfers.map(r => r.toward ?? ` ${r.end}`)).map(k => {
        const rows = set.transfers.filter(r => (r.toward ?? ` ${r.end}`) === k);
        return (
          <div className="fast-dir" key={`t${k}`}>
            <b>{rows[0].toward ? tr('subway.fast.towardTrains', { name: short(stationName(rows[0].toward, lang)) }) : endTitle(rows[0].end, station, tr, lang)}</b>
            <FastLines set={{ exits: [], transfers: rows }} station={station} bare />
          </div>
        );
      })}
    </div>
  );
}
