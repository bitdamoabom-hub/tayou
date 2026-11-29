'use client';
// /subway: arrivals at the nearest station (or the first favorite when logged in), by line and direction. Spec §4-3.
// Layout: the home header's sky with the station and a rail of both directions' trains, then one 방면 at a time behind tabs.
// Design: docs/design/subway-c.html
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { Bell, CalendarDays, Footprints, Map as MapIcon, MapPin, Megaphone, Moon, OctagonX, PenLine, Pencil, Search, Star, Sunrise, TrainFront, TriangleAlert } from 'lucide-react';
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
import type { Locker, Toilet } from '@/lib/kric.ts';
import type { LastTrain } from '@/lib/subway-last.ts';
import { kstNow } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { pollVisible } from '@/lib/poll.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadMe, loadSubwayAlerts, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { saveMode } from '@/lib/mode.ts';
import { VERDICT } from './MyBusHero.tsx';
import WalkSheet from './WalkSheet.tsx';
import SubwayAlertSheet from './SubwayAlertSheet.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import RideSheet, { SUB_BEFORE_KEY, type Ride } from './RideSheet.tsx';
import PlaceTicker, { usePlace } from './PlaceTicker.tsx';
import { CityChips, CitySheet, incidentTicks } from './CityInfo.tsx';
import { cityQuery, useCity } from '@/lib/use-city.ts';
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
import LateRideButton from './LateRideButton.tsx';
import { useLineView, type LineTrain } from './useLineView.ts';
import { boardedTrain, cardTrack, justPassed, legStatus, passedMine, PASSED_AT } from '@/lib/subway-motion.ts';
import { isExpressKind, isExpressStop } from '@/lib/subway-express.ts';
import expressJson from '@/lib/subway-express.json';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherText } from '@/lib/weather.ts';
import { sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';

const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const; // line icons: one stroke everywhere, 22 in the round buttons
const REFRESH_MS = 15_000; // the API's rows change every ~15-20 s; the server caches 10 s
const NEAR = 'near'; // key of the "가까운 역" chip: the closest station
const NEAR_WALK_M = 2000; // a searched station farther than this gets no walk estimate
const EXPRESS_KEY = 'tayou.subway.expressOnly';
const DIR_KEY = 'tayou.subway.dir'; // "station|line" → the 방면 (updn) last opened there
const readDirs = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(DIR_KEY) ?? '{}'); } catch { return {}; } };

/** A train from the position feed as an arrival row, for RideSheet (방금 떠난 열차, an arrival push after it left). */
const asTrain = (t: LineTrain, at: string): SubwayTrain => ({
  no: t.no, dest: t.dest, kind: t.itx ? 'ITX' : t.express ? '급행' : '일반', last: t.last, rawSec: null, stops: null, arriving: false, status: '', now: at, at: Date.now(),
});

/** Minutes left, or the status line when there's no countdown. */
const timeText = (s: ReturnType<typeof secondsLeft>, status: string, tr: Tr) =>
  s.sec === null ? status : s.sec < 60 ? tr('subway.soon') : tr(s.estimated ? 'subway.minAbout' : 'subway.min', { n: Math.round(s.sec / 60) });
/** The line's mark in the card header: "4" for 4호선, else its first two letters (수인, 경의, 공항). */
const lineMark = (name: string, lang: Lang) => /^(\d)호선/.exec(name)?.[1] ?? lineName(name, lang).slice(0, 2);
const asOf = (d: Date, lang: Lang) => d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export default function Subway() {
  const lang = useLang();
  const tr = useT(); // `t` is a train in this file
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
  const [form, setForm] = useState<{ dir: SubwayDirection } & ({ kind: 'last'; last: LastTrain; week: 1 | 2 | 3 } | { kind: 'first'; first: { time: string; dest: string }; week: 1 | 2 | 3 } | { kind: 'arrival' }) | null>(null);
  const [kinds, setKinds] = useState<SubwayDirection | null>(null); // 알림 받기 sheet for this 방면
  const [flash, setFlash] = useState<string | null>(null);
  const [ride, setRide] = useState<Ride | null | undefined>(undefined); // the train I'm on (하차 알림; undefined = not known yet)
  const [rideForm, setRideForm] = useState<{ dir: SubwayDirection; train: SubwayTrain; from?: string; dest?: string } | null>(null); // from: where a train that already left is now; dest: picked for me (길찾기)
  const [stopsFor, setStopsFor] = useState<{ dir: SubwayDirection; train: SubwayTrain } | null>(null); // 급행 정차역 시트
  const [rideParam, setRideParam] = useState<{ no: string; line: string | null; updn: string | null } | null>(null); // ?ride=<train no>&line&updn from an arrival push
  const [boardParam, setBoardParam] = useState<{ line: string; updn: string; dest: string | null } | null>(null); // ?boarded=1&line&updn&dest from 길찾기's 탔어요
  const [mapOpen, setMapOpen] = useState(false); // 전체 노선도
  const [lineSheet, setLineSheet] = useState<string | null>(null); // updn of the direction whose 노선 보기 is open
  const [passed, setPassed] = useState<Record<string, string>>({}); // line|updn → trains the position feed saw leave this station
  const [exOnly, setExOnly] = useState(false); // "급행만", remembered on this device
  useEffect(() => { try { setExOnly(localStorage.getItem(EXPRESS_KEY) === '1'); } catch { /* private mode */ } }, []);
  const toggleExpress = () => { const v = !exOnly; setExOnly(v); buzz(); try { localStorage.setItem(EXPRESS_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

  useEffect(() => {
    loadMe().then(u => {
      setMe(u);
      if (u) { loadSubwayAlerts().then(setSubAlerts); fetch('/api/subway/rides').then(r => r.json()).then(d => setRide(d.ride ?? null), () => {}); }
    });
    saveMode('subway');
    const q = new URLSearchParams(location.search), no = q.get('ride');
    setRideParam(no ? { no, line: q.get('line'), updn: q.get('updn') } : null);
    const bl = q.get('line'), bu = q.get('updn');
    setBoardParam(!no && q.has('boarded') && bl && bu ? { line: bl, updn: bu, dest: q.get('dest') } : null);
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
        if (s) { setPicked(s); setSelKey(`pick:${s.name}`); } else setUrlName(null);
      }, () => setUrlName(null));
  }, []);
  const waitUrl = urlName === undefined || (!!urlName && !selKey);
  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p); // shared CDN cache; re-sorted by the real position
    fetch(`/api/subway/stations?near=${q.lng},${q.lat}`).then(r => r.json())
      .then(d => setNear(byDistance(p, (d.stations ?? []) as SubwayStation[])), () => setNear([]));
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
  const storyRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  useEffect(() => { setLineId(null); setAlias(null); setLineSheet(null); if (sel) recordOpen(`subway:${sel.name}`, kstNow(new Date())); }, [sel?.name]); // eslint-disable-line react-hooks/exhaustive-deps -- once per station

  const open = (k: string) => { setSelKey(k); buzz(); };
  const openReport = (target: string | null) => (me === null ? requestLogin(tr('subway.login.report')) : setReport(target));
  const st = (s: string) => statusText(s, tr, n => stationName(n, lang));
  // The station's lines that sent no trains (after the last train, mostly): kept as chips that show the first trains.
  const offIds = sel && arr.lines ? [...new Set(sel.lines.map(lineIdOf))].filter((id): id is string => !!id && !arr.lines!.some(l => l.id === id)) : [];
  const offId = lineId && offIds.includes(lineId) ? lineId : arr.lines?.length === 0 ? offIds[0] ?? null : null;
  const line: SubwayLine | undefined = offId ? undefined : arr.lines?.find(l => l.id === lineId) ?? arr.lines?.[0];
  const chipCount = (arr.lines?.length ?? 0) + offIds.length;
  // One 방면 on screen at a time, remembered per station and line on this device.
  const dirKey = sel && line ? `${sel.name}|${line.id}` : '';
  const [dirPick, setDirPick] = useState<string | null>(null);
  useEffect(() => { setDirPick(dirKey ? readDirs()[dirKey] ?? null : null); }, [dirKey]);
  const dir = line?.directions.find(d => d.updn === dirPick) ?? line?.directions[0];
  const pickDir = (d: SubwayDirection) => {
    setDirPick(d.updn); buzz();
    try { localStorage.setItem(DIR_KEY, JSON.stringify({ ...readDirs(), [dirKey]: d.updn })); } catch { /* private mode */ }
  };
  // The sky follows the phone's clock, set after mount (the server render must not pick an hour), and the station's 실황.
  const weather = useWeather(sel);
  const city = useCity(cityQuery(sel ? { name: sel.name } : null));
  const [cityOpen, setCityOpen] = useState(false);
  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => setScene(sceneAt(new Date(now))), [Math.floor(now / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps -- once a minute
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? skySvg(scene, wx) : ''), [scene, wx]);
  // Both directions' train positions (the line sheet's feed, 5 s): the rail draws them, the board's status lines say where they are.
  const posId = line?.timetable ? '' : line?.id ?? ''; // timetable lines have no position feed
  const lv0 = useLineView(posId, sel?.name ?? '', line?.directions[0]?.updn ?? '');
  const lv1 = useLineView(posId, sel?.name ?? '', line?.directions[1]?.updn ?? '');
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
  const onArrival = (d: SubwayDirection) => (me ? setForm({ dir: d, kind: 'arrival' }) : requestLogin(tr('subway.login.arrival')));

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
    const feed = [lv0, lv1][l.directions.indexOf(d)], view = feed?.view;
    if (!view) return;
    const lt = view.trains.find(x => x.no === rideParam.no);
    if (lt) {
      const p = feed.place(lt, Date.now()), at = view.rows[Math.floor(p)] ?? '';
      setRideForm({ dir: d, train: asTrain(lt, at), from: p >= view.mine + PASSED_AT ? at : undefined });
    }
    setRideParam(null);
  }, [rideParam, me, arr.lines, line?.id, dir?.updn, lv0.view, lv1.view]); // eslint-disable-line react-hooks/exhaustive-deps -- arr.lines changes with the station

  // 길찾기's 탔어요 names the line, the direction and where to get off: open that line, find the train I'm on in its position feed
  // (lib/subway-motion.ts boardedTrain) and open the 하차 sheet with my stop picked. Not sure which train: the list stays for me to pick.
  useEffect(() => {
    if (!boardParam || !me || !arr.lines) return;
    const l = arr.lines.find(x => x.id === boardParam.line), d = l?.directions.find(x => x.updn === boardParam.updn);
    if (!l || !d) return setBoardParam(null);
    if (line?.id !== l.id || dir?.updn !== d.updn) {
      setLineId(l.id); setDirPick(d.updn);
      try { localStorage.setItem(DIR_KEY, JSON.stringify({ ...readDirs(), [`${sel?.name}|${l.id}`]: d.updn })); } catch { /* private mode */ }
      return; // runs again once that line's feed is in
    }
    if (!POSITION_LINES[l.id]) return setBoardParam(null);
    const feed = [lv0, lv1][l.directions.indexOf(d)], view = feed?.view;
    if (!view) return;
    const b = boardedTrain(view.trains.map(t => ({ t, p: feed.place(t, Date.now()) })), view.mine);
    if (b) {
      const at = view.rows[Math.floor(b.p)] ?? '';
      setRideForm({ dir: d, train: asTrain(b.t, at), from: b.p >= view.mine + PASSED_AT ? at : undefined, dest: boardParam.dest ?? undefined });
    }
    setBoardParam(null);
  }, [boardParam, me, arr.lines, line?.id, dir?.updn, lv0.view, lv1.view]); // eslint-disable-line react-hooks/exhaustive-deps -- as above
  const cancelRide = async () => { await fetch('/api/subway/rides', { method: 'DELETE' }).catch(() => null); setRide(null); buzz(); };

  const hasAlert = (d: SubwayDirection, kind: 'last' | 'first' | 'arrival') =>
    !!sel && !!line && subAlerts.some(a => a.kind === kind && a.name === sel.name && a.line_id === line.id && a.updn === d.updn);
  /** Rows still worth showing: no refresh for 10 min = stale; the 도착 row outlives the train, so drop it once the position feed has it past here. */
  const live = (d: SubwayDirection) => {
    const gone = (passed[`${line!.id}|${d.updn}`] ?? '').split(',');
    return d.trains.map(t => ({ t, s: secondsLeft(t, now) }))
      .filter(r => !r.s.stale && !(r.t.no && (r.t.arriving || (r.t.stops ?? 9) <= 1) && gone.includes(r.t.no)));
  };
  const board = (d: SubwayDirection) => {
    const all = live(d);
    const exHere = !!sel && isExpressStop(expressJson, line!.id, sel.name) === true; // express trains stop here (listed lines only)
    const exView = exHere && exOnly;
    const rows = exView ? all.filter(r => isExpressKind(r.t.kind)) : all;
    // The first train still catchable on foot decides the verdict.
    const v = walkMin === null ? null : rows.map(({ t, s }) => {
      const band = s.sec !== null ? etaBand(s.sec, null) : null;
      return band && { t, v: verdict(band, walkMin * 60, t.stops) };
    }).find(x => x && x.v.kind !== 'missed');
    const i = line!.directions.indexOf(d);
    const feed = [lv0, lv1][i], view = feed?.view;
    // 방금 떠난 열차: the position feed has it 1–2 stations on; 탔어요 still works by its number.
    const jp = view && POSITION_LINES[line!.id] ? justPassed(view.trains.map(t => ({ t, p: feed!.place(t, now) })), view.mine) : null;
    const left = jp && ride?.trainNo !== jp.t.no
      ? { t: asTrain(jp.t, view!.rows[Math.floor(jp.p)] ?? ''), at: view!.rows[Math.floor(jp.p)] ?? '', next: view!.rows[Math.floor(jp.p) + 1] ?? '' } : null; // next: what the train's own screen shows
    /** From the position feed when it has the train (the arrival row's words are as old as the row), else the row's. */
    const where = (t: SubwayTrain, sec: number | null) => {
      const p = view && t.no ? view.trains.find(x => x.no === t.no) : undefined;
      return st((p && legStatus(p.leg, view!.rows, view!.mine, now)) ?? statusNow(t, sec));
    };
    const l = lasts[d.updn]?.last;
    const toward = tr('subway.toward', { name: stationName(d.heading, lang) });
    const heading = stationName(d.heading, lang);
    return (
      <section className="card sub-board" style={{ '--lc': line!.color } as CSSProperties} aria-label={`${lineName(line!.name, lang)} ${toward}`}>
        <div className="sub-tabs" role="tablist" aria-label={tr('subway.dirs')}>
          {line!.directions.map(x => (
            <button key={x.updn + x.heading} role="tab" aria-selected={x === d} onClick={() => pickDir(x)}><b>{lang === 'ko' ? x.heading : tr('subway.toward', { name: stationShort(x.heading, lang) })}</b><span>{updnText(x.updn, tr)}</span></button>
          ))}
        </div>
        <div className="sub-bh">
          <span className="sub-times">
            {l && <span className="pill"><Moon {...IC} /> {tr('subway.last')} <b>{clockText(l.time)}</b></span>}
            {l?.first && <span className="pill"><Sunrise {...IC} /> {tr('subway.first')} <b>{clockText(l.first.time)}</b></span>}
          </span>
          <span className="sub-acts">
            <button className="pill tap-pill" onClick={() => openReport(`${line!.id}:${d.updn}`)} aria-label={tr('subway.reportAria', { dir: heading })}><Megaphone size={14} aria-hidden /> {tr('subway.report')}</button>
            {exHere && <button className={`pill tap-pill${exOnly ? ' on' : ''}`} aria-pressed={exOnly} onClick={toggleExpress}>{tr('subway.exOnly')}</button>}
            {!line!.noAlerts && <button className="pill tap-pill ak-bell" onClick={() => (me ? setKinds(d) : onArrival(d))} aria-label={tr('subway.alertAria', { dir: heading })}><Bell {...IC} />{tr('subway.alert')}</button>}
          </span>
        </div>
        {line!.timetable && <p className="muted sub-row sub-tt">{tr('subway.ttNote')}</p>}
        {rows.map(({ t, s }, k) => (
          <div className={`sub-row${k ? '' : ' first'}`} key={(t.no || t.rawSec) + t.dest}>
            <span className={`big${s.sec !== null && s.sec < 180 ? '' : ' later'}`}>{timeText(s, st(t.status), tr)}</span>
            <span className="grow">
              <b>{tr('subway.bound', { name: stationName(t.dest, lang) })}</b>
              {!k && chipsFor(place.groups ?? [], `${line!.id}:${d.updn}`).map(c => <span key={c.text} className={`rp-chip ${c.tone}`}>{c.text}</span>)}
              {t.kind && t.kind !== '일반' && (isExpressKind(t.kind) && isExpressStop(expressJson, line!.id, sel!.name) !== null
                ? <button className="pill on tap-pill" onClick={() => { setStopsFor({ dir: d, train: t }); buzz(); }} aria-label={tr('subway.stopsAria', { dest: stationName(t.dest, lang), kind: kindText(t.kind, tr) })}>{kindText(t.kind, tr)} ›</button>
                : <span className="pill on">{kindText(t.kind, tr)}</span>)}
              {t.last && <span className="pill">{tr('subway.last')}</span>}
              <span className="sub">{where(t, s.sec)}</span>
            </span>
            {t.no && POSITION_LINES[line!.id] && (
              <button className={`ride-btn${k ? '' : ' pri'}${ride?.trainNo === t.no ? ' on' : ''}`} onClick={() => onRide(d, t)} aria-label={tr('subway.rideAria', { dest: stationName(t.dest, lang) })}>{tr('subway.onBoard')}</button>
            )}
          </div>
        ))}
        {left && (
          <LateRideButton className="sub-late" icon={TrainFront} title={tr('subway.justLeft', { dest: stationName(left.t.dest, lang) })}
            sub={left.next ? tr('subway.nextStn', { name: stationName(left.next, lang) }) : tr('subway.tellMe')}
            onClick={() => (me ? setRideForm({ dir: d, train: left.t, from: left.at }) : requestLogin(tr('subway.login.ride')))} />
        )}
        {!rows.length && (exView ? <div className="sub-row"><ExpressNext lineId={line!.id} station={sel!.name} updn={d.updn} /></div>
          : <p className="muted sub-row">{tr('subway.noTrains')}</p>)}
        {v && (
          <div className={`hero-verdict ${v.v.kind}`}>
            <b>{VERDICT[v.v.kind](v.v, tr)}</b>{v.t !== rows[0].t && <span className="next"> · {tr('subway.byNext')}</span>}
          </div>
        )}
        {fastSplit && sel && !!(fastSplit.cards[i]?.exits.length || fastSplit.cards[i]?.transfers.length) && (
          <div className="sub-fast"><FastLines set={fastSplit.cards[i]} station={sel.name} hint plat={{ line: line!.name, color: line!.color, heading: d.heading }} /></div>
        )}
        <div className="sub-bf">
          <span>{lineName(line!.name, lang)} · {toward}</span>
          {!line!.timetable && <button className="link-btn" onClick={() => { setLineSheet(d.updn); buzz(); }}>{tr('subway.lineView')}</button>}
        </div>
      </section>
    );
  };

  return (
    <div className="page">
      <header className={`hh sub-sky${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {/* our own drawing (lib/sky-svg.ts): numbers only, no outside text */}
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="sub-nav">
          <Link href="/">{tr('subway.home')}</Link>
          <Link href="/buses">{tr('subway.toBus')}</Link>
        </div>
        {sel && alias !== null ? (
          <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameSubwayFavorite(sel, alias); setAlias(null); }}>
            <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder={tr('subway.aliasPh')}
              aria-label={tr('subway.aliasLabel', { name: stationLabel(sel.name, lang) })} enterKeyHint="done" />
            <button className="btn">{tr('alerts.save')}</button>
            <button type="button" className="btn ghost" onClick={() => setAlias(null)}>{tr('alerts.cancel')}</button>
          </form>
        ) : (
          <div className="sub-stn">
            {line && chipCount <= 1 && <span className="ln-mark" style={{ '--lc': line.color } as CSSProperties} aria-hidden>{lineMark(line.name, lang)}</span>}
            <h1 className="ellipsis">{sel ? `${fav?.alias ? `${fav.alias} · ` : ''}${stationLabel(sel.name, lang)}` : tr('subway.title')}</h1>
            {arr.lines && chipCount > 1 && (
              <span className="sub-lines" role="group" aria-label={tr('subway.lines')}>
                {arr.lines.map(l => (
                  <button key={l.id} aria-pressed={l === line} onClick={() => { setLineId(l.id); buzz(); }}>
                    <span className="ln-mark" style={{ '--lc': l.color } as CSSProperties} aria-hidden>{lineMark(l.name, lang)}</span>{lineName(l.name, lang)}
                  </button>
                ))}
                {offIds.map(id => (
                  <button key={id} className="off" aria-pressed={id === offId} onClick={() => { setLineId(id); buzz(); }}>
                    <span className="ln-mark" style={{ '--lc': LINES[id].color } as CSSProperties} aria-hidden>{lineMark(LINES[id].name, lang)}</span>{lineName(LINES[id].name, lang)}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        {sel && (
          <div className="sub-meta">
            <button onClick={() => (fav ? setWalk(true) : notify(tr('subway.walkFavOnly')))}>
              <Footprints {...IC} /> {walkMin !== null ? tr(walkGuess ? 'bus.my.walkAbout' : 'bus.my.walk', { n: walkMin }) : tr('bus.my.walkSet')}
            </button>
            {weather && <span>{weatherText(weather, tr)}<small>{tr('subway.kma')}</small></span>}
            <CityChips city={city} bus={false} onOpen={() => setCityOpen(true)} />
            <button className={fav ? 'on' : ''} aria-pressed={!!fav} onClick={() => {
              if (fav && key.startsWith('fav:')) { setPicked(sel); setSelKey(`pick:${sel.name}`); } // unsaving keeps the station on screen
              toggleSubwayFavorite(sel); buzz();
            }}><Star {...IC} />{tr(fav ? 'bus.my.faved' : 'bus.my.fav')}</button>
            {fav && alias === null && <button onClick={() => setAlias(fav.alias ?? '')}><Pencil {...IC} /> {tr('bus.my.alias')}</button>}
          </div>
        )}
        {sel && <PlaceTicker groups={place.groups} posts={place.posts} acc={incidentTicks(city, Date.now())} onAcc={() => setCityOpen(true)} onOpen={() => storyRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })} onReport={() => openReport(line && dir ? `${line.id}:${dir.updn}` : null)} />}
        <div className="sub-pick" role="group" aria-label={tr('subway.pick')}>
          <button aria-pressed={key === NEAR} onClick={() => open(NEAR)}>
            <MapPin {...IC} />{tr('subway.near')}{near?.[0]?.dist !== undefined && <small>{formatDist(near[0].dist)}</small>}
          </button>
          {nearMode && near?.slice(1).map(s => (
            <button key={s.name} aria-pressed={key === `near:${s.name}`} onClick={() => open(`near:${s.name}`)}>{stationName(s.name, lang)}<small>{formatDist(s.dist ?? 0)}</small></button>
          ))}
          {favs?.map(f => (
            <button key={f.name} aria-pressed={key === `fav:${f.name}`} onClick={() => open(`fav:${f.name}`)}><Star {...IC} />{f.alias || stationName(f.name, lang)}</button>
          ))}
          <Link href="/map?find=1"><Search {...IC} />{tr('subway.find')}</Link>
          <button onClick={() => { setMapOpen(true); buzz(); }}><MapIcon {...IC} />{tr('subway.map')}</button>
        </div>
        {sel && line && (
          <SkyRail color={line.color} views={[lv0, lv1]} station={sel.name} now={now} shown={dir?.updn}
            dirs={line.directions.slice(0, 2).map(d => ({ updn: d.updn, trains: live(d).map(r => r.t) }))}
            onPassed={(updn, nos) => setPassed(p => (p[`${line.id}|${updn}`] === nos ? p : { ...p, [`${line.id}|${updn}`]: nos }))} />
        )}
      </header>

      <div className="sub-over">
        {ride === null && <AfterRideAsk mode="subway" riding={false} />}
        {ride && (
          <div className="card ride-banner" role="status">
            <span className="grow"><TrainFront {...IC} /> {rich(tr('subway.ride.getOff', { dest: stationName(ride.destName, lang) }))} <span className="muted">· {tr('subway.ride.info', { line: lineName(LINES[ride.lineId]?.name ?? '', lang), no: ride.trainNo, before: tr(SUB_BEFORE_KEY[ride.before]) })}</span></span>
            <button className="pill tap-pill" onClick={cancelRide}>{tr('subway.ride.stop')}</button>
          </div>
        )}

        {nearMode && !sel && !waitUrl && (
          geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}><MapPin {...IC} size={16} /> {tr('subway.allowGeo')}</button>
          : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton card-skel" />
          : near?.length === 0 ? <div className="card empty"><p>{tr('subway.none2km')}</p><Link className="btn" href="/map?find=1">{tr('subway.findByName')}</Link></div>
          : <div className="card empty"><p>{tr('subway.noGeo')}</p><Link className="btn" href="/map?find=1">{tr('subway.findByName')}</Link></div>
        )}
        {(sel === undefined || (sel && !arr.lines && !arr.error)) && !(nearMode && !sel && !waitUrl) && <div className="skeleton card-skel" />}

        {sel && (
          <>
            {arr.error && <div className="card"><p className="error" style={{ margin: 0 }}>{arr.error}</p></div>}
            {arr.realtime === false && <div className="card"><p className="muted" style={{ margin: 0 }}>{tr('subway.noRealtime')}</p></div>}
            {arr.lines?.length === 0 && arr.realtime !== false && !offId && <div className="card"><p className="muted" style={{ margin: 0 }}>{tr('subway.noneHere')}</p></div>}
            {dir && board(dir)}
            {offId && <OffLine key={offId} station={sel.name} id={offId} />}
            <div className="section-title" ref={storyRef}><span>{tr('subway.reports', { name: stationLabel(sel.name, lang) })}</span>
              <button className="link-btn" onClick={() => openReport(line && dir ? `${line.id}:${dir.updn}` : null)}><Megaphone size={14} aria-hidden /> {tr('subway.report')}</button></div>
            {place.groups ? <ReportList groups={place.groups} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
            <div className="section-title"><span>{tr('subway.stories', { name: stationLabel(sel.name, lang) })}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span>
              <button className="link-btn" onClick={() => (me === null ? requestLogin(tr('subway.login.write')) : setWriting(true))}><PenLine size={14} aria-hidden /> {tr('subway.write')}</button></div>
            {place.posts ? <PostList posts={place.posts} showPlace={false} more={!!place.posts.length && <a className="cm-more" href="/town">{tr('subway.moreTown')}</a>} />
              : <div className="skeleton card-skel" />}
          </>
        )}
      </div>

      {sel && (
        <>
          <NoticeBanners notices={notices} line={line?.name} tr={tr} lang={lang} />
          {fastSplit && <FastRest set={fastSplit.rest} station={sel.name} />}
          <StationToilets key={sel.name} list={fast.toilets} line={line?.name} />
          <StationLockers key={`l${sel.name}`} list={fast.lockers} line={line?.name} />
          {arr.at && (
            <button className="refresh" onClick={() => { arr.refresh(); buzz(); }}>
              {tr('subway.asOf', { time: asOf(arr.at, lang) })}
            </button>
          )}
        </>
      )}

      {kinds && sel && line && (() => {
        const l = lasts[kinds.updn]?.last, left = me?.left;
        return (
          <AlertKindSheet label={tr('alerts.kind.title')} title={tr('alerts.kind.title')} sub={`${stationName(sel.name, lang)} · ${tr('alerts.toward', { name: stationName(kinds.heading, lang) })}`}
            options={[
              { key: 'arrival', icon: CalendarDays, title: tr('alerts.kind.daily'), sub: tr('alerts.kind.dailySubway'), left: left?.regular, on: hasAlert(kinds, 'arrival') },
              ...(l ? [{ key: 'last', icon: Moon, title: tr('alerts.kind.lastTrain'), sub: tr('alerts.kind.at', { time: clockText(l.time) }), left: left?.subwayLast, on: hasAlert(kinds, 'last') }] : []),
              ...(l?.first ? [{ key: 'first', icon: Sunrise, title: tr('alerts.kind.first'), sub: tr('alerts.kind.at', { time: clockText(l.first.time) }), left: left?.regular, on: hasAlert(kinds, 'first') }] : []),
            ]}
            onPick={k => { const d = kinds; setKinds(null); if (k === 'last') onLast(d); else if (k === 'first') onFirst(d); else onArrival(d); }}
            onClose={() => setKinds(null)} />
        );
      })()}
      {form && sel && line && (
        <SubwayAlertSheet {...(form.kind === 'last' ? form : { ...form, walkMin })} name={sel.name} line={line} onClose={() => setForm(null)}
          onSaved={() => {
            setFlash(tr(({ last: 'subway.made.last', first: 'subway.made.first', arrival: 'subway.made.arrival' } as const)[form.kind])); setForm(null);
            setTimeout(() => setFlash(null), 3000); loadSubwayAlerts().then(setSubAlerts); loadMe().then(setMe, () => {});
          }} />
      )}
      {stopsFor && sel && line && (
        <ExpressStopsSheet name={sel.name} line={line} dir={stopsFor.dir} train={stopsFor.train} onClose={() => setStopsFor(null)}
          onRide={stopsFor.train.no && POSITION_LINES[line.id] ? () => { const f = stopsFor; setStopsFor(null); onRide(f.dir, f.train); } : undefined} />
      )}
      {rideForm && sel && line && (
        <RideSheet name={sel.name} line={line} dir={rideForm.dir} train={rideForm.train} from={rideForm.from} pre={rideForm.dest} onClose={() => setRideForm(null)}
          onSaved={r => { setRide(r); if (placeKey) rememberRide('subway', { place: placeKey, placeName: stationTitle(sel.name), targetId: `${r.lineId}:${r.updn}`, targetName: `${line.name} ${rideForm.dir.heading}`.slice(0, 20) }); setRideForm(null); setFlash(tr('subway.rideSaved', { name: stationName(r.destName, lang) })); setTimeout(() => setFlash(null), 3000); }} />
      )}
      {report !== undefined && sel && placeKey && (
        <ReportSheet place={placeKey} placeName={stationTitle(sel.name)} mode="subway" target={report}
          targets={(arr.lines ?? []).flatMap(l => l.directions.map(d => ({ id: `${l.id}:${d.updn}`, name: `${l.name} ${d.heading}`.slice(0, 20) })))}
          onClose={() => setReport(undefined)}
          onSaved={() => { setReport(undefined); setFlash(tr('bus.my.reportSent')); setTimeout(() => setFlash(null), 3000); place.reload(true); }} />
      )}
      {writing && sel && placeKey && (
        <WriteSheet places={[{ key: placeKey, name: stationTitle(sel.name), mode: 'subway' }, ...(my ?? []).filter(x => x.key !== placeKey)]} place={placeKey}
          onClose={() => setWriting(false)} onSaved={() => { setWriting(false); setFlash(tr('bus.my.posted')); setTimeout(() => setFlash(null), 3000); place.reload(true); }} />
      )}
      {flash && <div className="flash" role="status">✓ {flash}</div>}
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
      if (r?.ok) setState({ lines: d.lines, realtime: d.realtime, error: null, at: new Date() });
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
    <section className="card sub-off" style={{ '--lc': LINES[id].color } as CSSProperties}>
      <p className="muted">{tr('subway.offNow')}</p>
      {firsts?.map(f => <p key={f.dest + f.time}><Sunrise {...IC} /> {rich(tr('subway.af.firstTrain', { time: clockText(f.time), dest: stationName(f.dest, lang) }))}</p>)}
    </section>
  );
}

const SIDE = 2; // stations drawn on each side of mine
/** Left offset on the rail: mine in the middle, side -1 = left half, 1 = right; trains beyond SIDE wait at the end. */
const railX = (pos: number, side: number) => `${50 + side * (Math.min(pos, SIDE + 0.6) / (SIDE + 0.6)) * 46}%`;

/** The rail across the sky: my station in the middle, the first direction's trains coming from the left (moving right), the
 *  second's from the right. The shown 방면's trains are lit, the other's dimmed. Positions come from the line sheet's feed
 *  (between stations, like 노선 보기); until it loads, or on lines without it, from the arrival rows. */
type LineFeed = ReturnType<typeof useLineView>;
function SkyRail({ color, views, station, now, shown, dirs, onPassed }: {
  color: string; views: LineFeed[]; station: string; now: number; shown?: string;
  dirs: { updn: string; trains: SubwayTrain[] }[]; onPassed: (updn: string, nos: string) => void;
}) {
  const lang = useLang();
  return (
    <div className="sub-rail" style={{ '--lc': color } as CSSProperties} aria-hidden="true">
      <i className="bar" />
      {dirs.map((d, k) => (
        <RailSide key={d.updn} side={k ? 1 : -1} feed={views[k]} trains={d.trains} now={now}
          off={d.updn !== shown} onPassed={nos => onPassed(d.updn, nos)} />
      ))}
      <i className="st me" style={{ left: '50%' }} />
      <span className="nm me" style={{ left: '50%' }}>{short(stationName(station, lang))}</span>
    </div>
  );
}

function RailSide({ side, feed: { view, place }, trains, now, off, onPassed }: {
  side: -1 | 1; feed: LineFeed; trains: SubwayTrain[]; now: number; off: boolean; onPassed: (nos: string) => void;
}) {
  const lang = useLang();
  const tr = useT();
  const pts = view ? view.trains.map(t => ({ t, p: place(t, now) })) : [];
  const gone = view ? passedMine(pts, view.mine).sort().join(',') : '';
  useEffect(() => onPassed(gone), [gone]); // eslint-disable-line react-hooks/exhaustive-deps -- onPassed is a new closure every render
  const byNo = new Map(trains.map(t => [t.no, t]));
  const minText = (t: SubwayTrain | undefined) => { // minutes above a train, from its arrival row
    const s = t && secondsLeft(t, now);
    return !s || s.stale || s.sec === null ? '' : s.sec < 60 ? tr('subway.soon') : tr('subway.min', { n: Math.round(s.sec / 60) });
  };
  const chips = view
    ? cardTrack(pts, view.mine, SIDE).map(({ t, pos }) => ({ key: t.no, pos, min: minText(byNo.get(t.no)) }))
    // arrival rows give stops away; as rows from the top (p = -pos, mine 0) cardTrack keeps the near ones and the next beyond
    : cardTrack(trains.flatMap(t => { const p = trackPos(t, now); return p === null ? [] : [{ t, p: -p }]; }), 0, SIDE).map(({ t, pos }) => ({ key: (t.no || t.rawSec) + t.dest, pos, min: minText(t) }));
  const names = Array.from({ length: SIDE }, (_, i) => (view ? view.rows[view.mine - i - 1] : ''));
  return (
    <>
      {names.map((n, i) => n === undefined ? null : (
        <span key={i}>
          <i className="st" style={{ left: railX(i + 1, side) }} />
          {n && <span className="nm" style={{ left: railX(i + 1, side) }}>{short(stationName(n, lang))}</span>}
        </span>
      ))}
      {chips.map(({ key, pos, min }) => (
        <span key={key} className={`tr${off ? ' off' : ''}`} style={{ left: railX(pos, side) }}>
          {(min || pos > SIDE) && <b>{min || tr('subway.stops', { n: Math.round(pos) })}</b>}
          <i />
          <em>{side < 0 ? '›' : '‹'}</em>
        </span>
      ))}
    </>
  );
}

type FastRow = Omit<FastExit, 'stn'>;
type TransferRow = Omit<FastTransfer, 'stn'>;
type Fast = { exits: FastRow[]; transfers: TransferRow[]; toilets: Toilet[]; lockers: Locker[] };
const NO_FAST: Fast = { exits: [], transfers: [], toilets: [], lockers: [] };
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
      .then(j => { if (alive && j) setList(j.notices ?? []); });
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
      .then(j => { if (alive && j) setFast({ exits: j.exits ?? [], transfers: j.transfers ?? [], toilets: j.toilets ?? [], lockers: j.lockers ?? [] }); });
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
