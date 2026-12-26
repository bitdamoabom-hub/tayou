'use client';
// 외출 홈 (docs/design/home-samples-2026-12-22/9.html, picked by the user 12-23): the stops and the station within 500 m in one list under the map.
// One place is open, the others say their next bus or train in one line. The first PLACES ask for arrivals; the rest once opened.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Bell, Bus, Check, ChevronDown, ChevronRight, MapPin, Star, TrainFront } from 'lucide-react';
import { DEFAULT_STOPS, kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import { onWay } from '@/lib/city.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useFavorites } from '@/lib/favorites.ts';
import { distM, formatDist, type LatLng } from '@/lib/geo.ts';
import { askable, lastLines } from '@/lib/home-ask.ts';
import { isNight } from '@/lib/home-now.ts';
import { stopHref } from '@/lib/my-bus.ts';
import { headed, lineBadge, nearPlaces, routeParts, STATION, walkMin, type NearPlace, type NearStation, type NearStop, type StopCard, type Tone } from '@/lib/near-stops.ts';
import { arrivalPollMs, lateOnce, pollVisible } from '@/lib/poll.ts';
import { KEEP_STALE_MS } from '@/lib/stale.ts';
import { lineName, stationLabel } from '@/lib/station-names.ts';
import { stationFace, stopFace } from '@/lib/stop-face.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useSubwayFavorites } from '@/lib/subway-favorites.ts';
import { lineInk, secondsLeft, type SubwayDirection, type SubwayLine, type SubwayTrain } from '@/lib/subway.ts';
import { useRoad } from '@/lib/use-city.ts';
import { REFRESH_MS, useLive } from '@/lib/use-live.ts';
import { useNow } from '@/lib/use-now.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import { CitySheet, RoadLine } from './CityInfo.tsx';
import { AskBus, AskLast, AskTrain, useLasts, type RailAlert } from './HomeAsk.tsx';
import HomeMap, { type HomeMark, type OnLook } from './HomeMap.tsx';
import { hubLabel } from './HomeOut.tsx';
import type { Station } from './StationSheet.tsx';
import Tick from './Tick.tsx';

const PLACES = 5, PAIR_ROWS = 2, ROWS = 3, DRAWN = 9;
const PLATFORM_MIN = 2; // from the station's door to the platform (lib/nearby.ts)
const RETRY_MS = 10_000; // the stops around a new place could not be loaded (a tunnel)
const TRAIN_ASK_SEC = 180; // a train nearer than this: no time left for an alert
const TONE: Record<Tone, string> = { blue: 'var(--hn-blue)', green: 'var(--hn-green)', red: 'var(--hn-red)' };

/** off: turns the one-off for this bus off; null when there is none (a regular alert is changed in the 알림 tab). */
export type BusAlert = { on: (s: Station, a: Arrival) => boolean; busy: boolean; ask: (s: Station, a: Arrival) => void; off: (s: Station, a: Arrival) => (() => void) | null };
/** near: the place it is for. */
export type Near = { near: string; stops: NearStop[]; station: NearStation | null; failed?: boolean };

let kept: Near | null = null; // the last answer: the home slides back in with its stops on it

/** The stops around and the nearest station (CDN a day); empty when it can't be loaded (offline too). */
export async function loadNear(near: string, signal: AbortSignal): Promise<Near> {
  const d = await fetch(`/api/places/stops?near=${near}`, { signal }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const got: Near = { near, stops: d?.stops ?? [], station: d?.station ?? null, failed: !d?.stops };
  if (d?.stops) kept = got;
  return got;
}

/** loadNear, null until the first answer. As I move the last answer stays until the next one is here. */
export function useNear(near: string | null): Near | null {
  const [v, setV] = useState<Near | null>(() => (kept?.near === near ? kept : null));
  useEffect(() => {
    if (!near) return setV(null);
    const c = new AbortController();
    const stop = pollVisible(async () => {
      const got = kept?.near === near ? kept : await loadNear(near, c.signal);
      if (c.signal.aborted) return null;
      setV(old => (got.failed && old ? old : got));
      return got.failed ? RETRY_MS : null;
    });
    return () => { c.abort(); stop(); };
  }, [near]);
  return v;
}

type Live = { list: Arrival[]; at: number; short?: boolean };

/** Stop id → its arrivals (absent = loading, null = couldn't load), refreshed like the stop screen. off: keeps what it has.
 *  folded: these rows may go without GBIS's times or seats (short); opened, such a place is asked again at once. */
function useArrivals(stops: StopCard[], off: boolean, folded: boolean): Record<string, Live | null> {
  const [got, setGot] = useState<Record<string, Live | null>>({}), [again, setAgain] = useState(0);
  const fold = useRef(folded);
  fold.current = folded;
  const lacks = !folded && stops.some(s => got[s.id]?.short);
  useEffect(() => { if (lacks) setAgain(n => n + 1); }, [lacks]);
  const key = stops.map(s => `${s.region}/${s.id}`).sort().join(','); // sorted: the nearer side changes as I walk, the stops don't
  useEffect(() => {
    if (off || !key) return;
    let alive = true;
    const pace = lateOnce();
    const stop = pollVisible(async () => {
      const next = await Promise.all(key.split(',').map(async k => {
        const d = await fetch(`/api/stations/${k}/arrivals${fold.current ? '?folded=1' : ''}`).then(r => (r.ok ? r.json() : null)).catch(() => null), id = k.split('/')[1];
        if (alive) setGot(p => ({ ...p, [id]: d ? { list: d.arrivals, at: dataTime(Date.now(), d.age), short: d.short } : p[id] && Date.now() - p[id]!.at < KEEP_STALE_MS ? p[id] : null }));
        return { late: d?.late, ms: d ? arrivalPollMs(d.arrivals) : REFRESH_MS };
      }));
      return pace(next.some(n => n.late), Math.min(...next.map(n => n.ms)));
    });
    return () => { alive = false; stop(); };
  }, [key, off, again]);
  return got;
}

/** useLive that keeps showing the last value while off. */
function useTrains(name: string | undefined, off: boolean): SubwayLine[] | null | undefined {
  const url = name ? `/api/subway/arrivals?name=${encodeURIComponent(name)}` : null;
  const live = useLive<SubwayLine[]>(off ? null : url, d => d.lines ?? []);
  const last = useRef<SubwayLine[] | null | undefined>(undefined);
  if (live !== undefined) last.current = live;
  return live ?? last.current;
}

/** Where the buses of each side of the road go: the big places, or the next stop when those don't tell the two apart. */
const ways = (p: NearPlace, lang: Lang): string[][] => {
  const names = p.sides.map(s => [...new Set(headed(s).map(n => hubLabel(n, lang)))]), same = names.length > 1 && names[0].join() === names[1].join();
  return p.sides.map(([s], i) => (names[i].length && !same ? names[i] : s.toward ? [stopLabel(s.toward)] : names[i]));
};
/** The same in one name, for the map: the farthest that is not on the other side's too. */
const way = (p: NearPlace, i: number, lang: Lang, t: Tr): string => {
  const all = ways(p, lang), name = all[i].filter(n => !all[1 - i].includes(n)).at(-1);
  return name ? t('home.near.towards', { names: name }) : '';
};
const signNo = (s: NearStop) => (no => (s.region === 'seoul' && /^\d{5}$/.test(no) ? `${no.slice(0, 2)}-${no.slice(2)}` : no))(s.mobile_no?.trim() ?? '');
const uniq = (names: string[] | undefined, lang: Lang) => [...new Set((names ?? []).map(n => hubLabel(n, lang)))].join(', ');
const inTime = (sec: number, t: Tr) => (sec < 60 ? t('home.soon') : `${Math.round(sec / 60)}${t('home.minUnit')}`);
export const placeLabel = (p: NearPlace, lang: Lang) => (p.st ? stationLabel(p.st.name, lang) : stopLabel(p.sides[0][0].name));
const linesOf = (st: NearStation | null) => (st ? st.lines ?? Object.keys(st.to).map(k => k.split('|')[0]) : undefined);
/** lines: a station's ([] = not known here); none = a bus stop. */
export const Face = ({ lines }: { lines?: string[] }) => <span className="hn-face" aria-hidden dangerouslySetInnerHTML={{ __html: lines ? stationFace(lines) : stopFace() }} />;

/** paused: a sheet is open over the home (the stop's own asks for its arrivals). slot: the alert card under the list, for the place open here.
 *  dot: where I am by now, me in smaller steps (lib/use-geo.ts). from: the name of a place picked, when me is that place and not where I am. */
export default function HomeNear({ me, dot, from, near, paused, onOpen, onLook, busAlert, railAlert, slot }: {
  me: LatLng; dot?: LatLng; from?: string; near: Near; paused: boolean; onOpen: (s: Station) => void; onLook: OnLook; busAlert: BusAlert; railAlert: RailAlert; slot: HTMLElement | null;
}) {
  const t = useT();
  const lang = useLang();
  const favs = useFavorites();
  const list = useMemo(() => nearPlaces(me, near.stops, near.station, new Set(favs?.map(f => f.id))), [me, near, favs]);
  const [wide, setWide] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = wide ? list : list.filter((p, i) => i < PLACES || p.key === picked), more = list.length - (wide ? PLACES : shown.length); // the one picked stays as others come nearer
  const cur = shown.find(p => p.key === picked) ?? list[0];
  const label = (p: NearPlace) => placeLabel(p, lang);
  const marks = useMemo<HomeMark[]>(() => shown.map((p, i) => ({ key: p.key, label: label(p), lines: linesOf(p.st), must: i < PLACES,
    sides: p.sides.length > 1 ? p.sides.map((s, k) => ({ at: { lat: s[0].lat, lng: s[0].lng }, way: way(p, k, lang, t) })) : [{ at: { lat: p.at.lat, lng: p.at.lng }, way: '' }] })), [list, shown.length, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useRef<HTMLElement>(null), was = useRef(cur.key);
  useEffect(() => { if (picked && picked !== was.current) intoView(open.current); }, [picked]);
  useEffect(() => { was.current = cur.key; });
  const st = near.station;
  // From 21:00 the card is for the last train, when the station near me has its times; else it stays with the place open.
  const clock = kstNow(new Date(useNow(30_000))).time, rail = list.find(p => p.key === STATION), subFavs = useSubwayFavorites();
  const lasts = useLasts(isNight(clock) && rail && !from ? st : null), own = subFavs?.find(f => f.name === st?.name)?.walkMin, walk = rail ? walkMin(rail.d) : 0;
  const tonight = isNight(clock) && rail && lasts ? lastLines(lasts, own ?? walk + PLATFORM_MIN, clock) : [], last = tonight.some(l => l.rows.length);
  return (
    <>
      <HomeMap me={me} dot={dot} from={from} marks={marks} sel={cur.key} onPick={setPicked} onLook={onLook} />
      <div className="hn-panel">
        {shown.map((p, i) => (
          <PlaceRow key={p.key} p={p} from={from} label={label(p)} open={p === cur} live={i < PLACES || p === cur} off={paused || !favs} // favorites decide which come first: wait for them, or others are asked too
            box={p === cur ? open : undefined} onPick={() => setPicked(p.key)} onOpen={onOpen} busAlert={busAlert} railAlert={railAlert}
            slot={p === cur && !last && !(isNight(clock) && rail && !lasts) ? slot : null} />
        ))}
        {more > 0 && (
          <button type="button" className="hn-more" aria-expanded={wide} onClick={() => setWide(w => !w)}>
            {t(wide ? 'home.near.restFold' : 'home.near.rest', { n: more })}<ChevronDown size={18} aria-hidden />
          </button>
        )}
        {st && !list.some(p => p.key === STATION) && (
          <Link className="hn-far" href={`/subway?station=${encodeURIComponent(st.name)}`}>
            <span>{t('home.near.farStation', { d: formatDist(distM(me, st)), name: stationLabel(st.name, lang) })}</span><ChevronRight size={18} aria-hidden />
          </Link>
        )}
      </div>
      {last && slot && createPortal(<AskLast st={st!} walk={own ?? walk} lines={tonight} alert={railAlert} />, slot)}
    </>
  );
}

const intoView = (el: HTMLElement | null) =>
  el?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

/** One bus or train way in the open place. more: what its drawer says. */
type Row = { key: string; no: string; color: string; goes: string; sec: number | null; more: () => ReactNode; s?: StopCard; a?: Arrival | null; onWay?: string | null };

function PlaceRow({ p, from, label, open, live, off, box, onPick, onOpen, busAlert, railAlert, slot }: {
  p: NearPlace; from?: string; label: string; open: boolean; live: boolean; off: boolean; box?: React.Ref<HTMLElement>;
  onPick: () => void; onOpen: (s: Station) => void; busAlert: BusAlert; railAlert: RailAlert; slot: HTMLElement | null;
}) {
  const t = useT();
  const lang = useLang();
  const now = useNow(10_000);
  const got = useArrivals(p.sides.flat(), off || !live, !open);
  const lines = useTrains(p.st?.name, off || !live);
  const road = useRoad(open ? p.sides.flat().filter(s => s.region === 'seoul').map(s => s.id) : [], off), [roadOpen, setRoadOpen] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const tap = (key: string) => { setOpenKey(k => (k === key ? null : key)); onPick(); }; // reading it: it stays open as I move

  const busRows = (side: StopCard[]): Row[] => side.flatMap(s => {
    const g = got[s.id], route = new Map(s.routes.map(r => [r.id, r])), sign = signNo(s);
    const row = (id: string, no: string, a: Arrival | null): Row => {
      const r = route.get(id), names = uniq(r?.to, lang), dest = a?.routeDestName ?? s.toward, sec = a && a.predictTimeSec1 !== null ? secLeft(a.predictTimeSec1, g!.at, now) : null;
      return {
        key: `${s.id}:${id}-${a?.staOrder ?? ''}`, no, color: TONE[r?.tone ?? 'blue'], goes: names || (dest ? t('home.toward', { dest: stopLabel(dest) }) : ''), sec, s, a, onWay: onWay(road?.ahead[s.id]?.[id], a?.locationNo1 ?? null, t),
        more: () => {
          const on = !!a && busAlert.on(s, a);
          return (
            <>
              {(names || dest) && <p>{names ? t('home.near.goes', { names }) : t('home.near.goesDest', { dest: stopLabel(dest!) })}</p>}
              {sign && <p className="sub">{t('home.near.signAt', { no: sign })}</p>}
              {!!a?.locationNo1 && <Approach away={a.locationNo1} />}
              {a && sec !== null && (on || canQuickOnceBus(a.locationNo1, a.predictTimeSec1) ? (
                <button type="button" className="hn-go" disabled={on || busAlert.busy} onClick={() => busAlert.ask(s, a)}>
                  {on ? <><Check size={20} aria-hidden /> {t('home.pick.alertOn')}</> : <><Bell size={20} aria-hidden /> {t('home.near.alert', { n: DEFAULT_STOPS })}</>}
                </button>
              ) : <Link className="hn-go" href={stopHref(s, a)}><MapPin size={20} aria-hidden /> {t('home.near.where')}</Link>) /* too close for an alert to help */}
            </>
          );
        },
      };
    };
    const seen = new Set(g?.list.map(a => String(a.routeId)));
    return [...(g?.list ?? []).map(a => row(String(a.routeId), a.routeName, a)), ...s.routes.filter(r => !seen.has(r.id)).map(r => row(r.id, r.no, null))];
  }).sort((a, b) => (a.sec ?? Infinity) - (b.sec ?? Infinity) || 0);

  const trains = (dir: SubwayDirection) => dir.trains.flatMap(x => (s => (s.sec !== null && !s.stale ? [{ x, sec: s.sec }] : []))(secondsLeft(x, now))).sort((a, b) => a.sec - b.sec);
  const trainRow = (l: SubwayLine, dir: SubwayDirection): Row & { next: number | null } => {
    const [a, z] = trains(dir), names = uniq(p.st!.to[`${l.id}|${dir.updn}`], lang), dest = hubLabel(dir.heading, lang);
    const bound = (x: SubwayTrain) => hubLabel(x.dest, lang), away = a && (a.x.arriving ? 0 : a.x.stops);
    return {
      key: `${l.id}|${dir.updn}`, no: lineName(l.name, lang), color: lineInk(l.color), goes: dest, sec: a?.sec ?? null, next: z?.sec ?? null,
      more: () => (
        <>
          <p>{names ? t('home.near.goes', { names }) : t('home.near.goesDest', { dest })}{a?.x.dest && `. ${t('home.near.bound', { dest: bound(a.x) })}`}</p>
          {z?.x.dest && <p className="sub">{t(z.sec < 60 ? 'home.near.nextSoon' : 'home.near.nextTrain', { t: inTime(z.sec, t), dest: bound(z.x) })}</p>}
          {!!away && <Approach away={away} rail />}
          {!l.noAlerts && <button type="button" className="hn-go" onClick={() => railAlert.ask({ name: p.st!.name, line: l, dir, walk: from ? undefined : walkMin(p.d) + PLATFORM_MIN })}><Bell size={20} aria-hidden /> {t('home.near.alertSub')}</button>}
        </>
      ),
    };
  };

  const buses = p.st ? [] : p.sides.map(s => busRows(s));
  const rail = (lines ?? []).map(l => ({ l, rows: l.directions.map(d => trainRow(l, d)) }));
  const rows = [...buses.flat(), ...rail.flatMap(x => x.rows)];
  const ids = p.sides.flat().map(s => s.id), waiting = p.st ? lines === undefined : ids.some(id => got[id] === undefined);
  const failed = p.st ? lines === null : !waiting && ids.every(id => got[id] === null);
  const min = t('home.near.walk', { n: walkMin(p.d) }), walk = !from ? min : from === label ? '' : t('home.look.walk', { name: from, walk: min }), both = p.sides.length > 1;

  if (!open) {
    const f = rows.reduce<Row | null>((a, b) => (b.sec !== null && (!a || b.sec < a.sec!) ? b : a), null);
    return (
      <section className="hn-place">
        <button type="button" className="hn-sum" aria-expanded={false} onClick={onPick}>
          <Face lines={linesOf(p.st)} />
          <span className="hn-nm"><b>{p.fav && <Star size={15} fill="currentColor" aria-label={t('home.near.fav')} />}{label}</b><small>{both ? t('home.near.both', { walk }) : walk}</small></span>
          {!live ? <span className="hn-nos">{[...new Set(p.sides.flat().flatMap(s => s.routes.map(r => r.no)))].join(', ')}</span>
            : f ? <><No row={f} /><Time sec={f.sec} /></>
            : waiting ? <i className="hn-skel" aria-hidden /> : <span className="hn-t none">{t('home.near.noInfo')}</span>}
        </button>
      </section>
    );
  }

  const few = buses.length > 1 ? PAIR_ROWS : ROWS, longest = Math.max(0, ...buses.map(w => w.length)), lim = all ? longest : few;
  // The bus opened stays in sight while others overtake it.
  const cut = buses.map(w => { const top = w.slice(0, lim), o = w.find(r => r.key === openKey); return o && !top.includes(o) ? [...top.slice(0, -1), o] : top; });
  const at = cut.map(w => w.findIndex(r => r.key === openKey)).find(i => i >= 0) ?? -1, opened = rows.find(r => r.key === openKey);
  const drawer = opened && <Drawer key={opened.key} r={opened} />;
  const heads = ways(p, lang);
  const part = (from: number, to: number) => cut.length > 1 ? (
    <div className="hn-two">
      {cut.map((w, i) => (
        <div key={i} className="hn-side">
          {!from && <h3><button type="button" onClick={() => onOpen(p.sides[i][0])}>{t('home.near.towards', { names: heads[i].join(', ') })}<ChevronRight size={15} aria-hidden /></button>
            {p.far && <small>{i ? t('home.near.across', { n: walkMin(p.sides[i][0].d) }) : t('home.near.side')}</small>}</h3>}
          {w.slice(from, to).map(r => <BusRow key={r.key} r={r} open={r.key === openKey} onTap={() => tap(r.key)} />)}
        </div>
      ))}
    </div>
  ) : <div className="hn-one">{cut[0]?.slice(from, to).map(r => <BusRow key={r.key} r={r} open={r.key === openKey} wide onTap={() => tap(r.key)} />)}</div>;
  const Icon = <Face lines={linesOf(p.st)} />;
  const asked = slot && buses.flatMap((w, i) => {
    const r = askable(w, x => !!x.a && busAlert.on(x.s!, x.a)), off = r && busAlert.off(r.s!, r.a!);
    return r ? [{ key: r.key, no: r.no, badge: <No row={r} />, way: heads[i].length ? t('home.near.towards', { names: heads[i].join(', ') }) : r.goes, time: <Time sec={r.sec} />,
      on: busAlert.on(r.s!, r.a!), toggle: !!off, onTap: off ?? (() => busAlert.ask(r.s!, r.a!)) }] : [];
  });
  const askedRail = slot && p.st ? (lines ?? []).map(line => ({ id: line.id, rows: line.directions.flatMap(dir => {
    const all = trains(dir), x = all.find(z => z.sec >= TRAIN_ASK_SEC) ?? all.at(-1);
    return x ? [{ line, dir, time: <Time sec={x.sec} />, ring: x.sec >= TRAIN_ASK_SEC }] : [];
  }) })).filter(l => l.rows.length) : [];
  const title = <>{p.fav && <Star size={17} fill="currentColor" aria-label={t('home.near.fav')} />}<span>{label}</span></>;

  return (
    <section className="hn-place on" ref={box}>
      <div className="hn-bar">
        {Icon}
        <h2>{p.st ? <Link href={`/subway?station=${encodeURIComponent(p.st.name)}`}>{title}<ChevronRight size={18} aria-hidden /></Link>
          : p.sides.length === 1 ? <button type="button" onClick={() => onOpen(p.sides[0][0])}>{title}<ChevronRight size={18} aria-hidden /></button> : title}</h2>
        <p>{walk}</p>
      </div>
      <div className="hn-in">
        <RoadLine near={road?.near} now={now} onOpen={() => { setRoadOpen(true); onPick(); }} />
        {failed && <p className="hn-none">{t('home.near.fail')}</p>}
        {waiting && !rows.some(r => r.sec !== null) ? [0, 1].map(i => <div key={i} className="hn-skel" />)
          : p.st ? (rail.length ? rail.map(({ l, rows: dirs }) => (
            <div key={l.id}>
              {Array.from({ length: Math.ceil(dirs.length / 2) }, (_, i) => dirs.slice(i * 2, i * 2 + 2)).map(two => (
                <div key={two[0].key} className="hn-two rail" style={{ '--k': lineInk(l.color) } as React.CSSProperties}>
                  <RailWay r={two[0]} open={two[0].key === openKey} onTap={() => tap(two[0].key)} />
                  <div className="hn-track"><b>{lineBadge(lineName(l.name, lang))}</b></div>
                  {two[1] ? <RailWay r={two[1]} open={two[1].key === openKey} onTap={() => tap(two[1].key)} /> : <span />}
                </div>
              ))}
              {dirs.some(r => r.key === openKey) && drawer}
            </div>
          )) : !failed && <p className="hn-none">{t('home.near.noTrain')}</p>)
          : <>{part(0, at < 0 ? lim : at + 1)}{drawer}{at >= 0 && at + 1 < Math.min(lim, longest) && part(at + 1, lim)}</>}
        {longest > few && !waiting && (
          <button type="button" className="hn-all" aria-expanded={all} onClick={() => { setAll(v => !v); setOpenKey(null); }}>
            {all ? t('home.near.fold') : t('home.near.allBuses', { n: new Set(p.sides.flat().flatMap(s => [...s.routes.map(r => r.id), ...(got[s.id]?.list ?? []).map(a => String(a.routeId))])).size })}<ChevronDown size={18} aria-hidden />
          </button>
        )}
      </div>
      {roadOpen && road && <CitySheet city={{ place: null, near: road.near, onTheWay: [] }} bus onClose={() => setRoadOpen(false)} />}
      {!!asked?.length && createPortal(<AskBus name={label} rows={asked} busy={busAlert.busy} />, slot!)}
      {askedRail.length > 0 && createPortal(<AskTrain name={p.st!.name} walk={walkMin(p.d) + PLATFORM_MIN} lines={askedRail} alert={railAlert} />, slot!)}
    </section>
  );
}

const tint = (r: Row) => ({ '--k': r.color }) as React.CSSProperties;

function No({ row }: { row: Row }) {
  const [no, town] = routeParts(row.no);
  return <b className="hn-no" style={tint(row)}>{no}{town && <small>{town}</small>}</b>;
}

function Time({ sec }: { sec: number | null }) {
  const t = useT();
  return sec === null ? <span className="hn-t none">{t('home.near.noInfo')}</span> : <b className="hn-t"><Tick>{inTime(sec, t)}</Tick></b>;
}

function BusRow({ r, open, wide, onTap }: { r: Row; open: boolean; wide?: boolean; onTap: () => void }) {
  const t = useT(), n = r.a?.remainSeatCnt1 ?? -1, seats = n >= 0 && t('bus.my.seats', { n }); // of the bus the time is for
  const mark = r.a?.detour ? t(seats ? 'home.near.detourShort' : 'home.near.detour') : r.onWay; // off its road: it may not meet the accident at all
  return (
    <button type="button" className="hn-row" aria-expanded={open} onClick={onTap}><No row={r} />{wide && <span className="hn-to">{r.goes}</span>}
      <span className="hn-when"><Time sec={r.sec} />{r.sec !== null && (mark || seats) && <small>{mark && <em>{mark}</em>}{mark && seats && ' · '}{seats}</small>}</span></button>
  );
}

function RailWay({ r, open, onTap }: { r: Row & { next: number | null }; open: boolean; onTap: () => void }) {
  const t = useT();
  return (
    <button type="button" className="hn-row way" aria-expanded={open} onClick={onTap}>
      <span className="hn-to">{t('home.toward', { dest: r.goes })}</span>
      <span><Time sec={r.sec} />{r.next !== null && <small>{t('home.near.next', { t: inTime(r.next, t) })}</small>}</span>
    </button>
  );
}

function Drawer({ r }: { r: Row }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { intoView(el.current); }, []); // braces: new browsers return a promise from it
  return <div ref={el} className="hn-open" style={tint(r)}><div className="hn-big"><No row={r} /><Time sec={r.sec} /></div>{r.more()}</div>;
}

/** The way it still has to come, a dot a stop. bell: show where the alert goes off (DEFAULT_STOPS before mine). */
export function Approach({ away, rail, bell }: { away: number; rail?: boolean; bell?: boolean }) {
  const t = useT();
  const n = Math.min(away, DRAWN), at = (k: number) => `${100 * (n - k) / n}%`; // shortcut: farther than DRAWN is drawn as DRAWN, the words say how far
  const Icon = rail ? TrainFront : Bus;
  return (
    <div className="hn-line">
      {Array.from({ length: n - 1 }, (_, i) => i + 1).filter(k => !bell || k !== DEFAULT_STOPS).map(k => <i key={k} style={{ left: at(k) }} aria-hidden />)}
      <i className="big" style={{ left: 0 }} aria-hidden><Icon size={18} /></i>
      <i className="ring" style={{ left: '100%' }} aria-hidden />
      <span className="l">{t(rail ? 'home.near.stationsAway' : 'home.stopsAway', { n: away })}</span>
      {bell && <><i className="bell" style={{ left: at(DEFAULT_STOPS) }} aria-hidden><Bell size={16} /></i><span style={{ left: at(DEFAULT_STOPS) }}>{t('home.near.bell')}</span></>}
      <span className="r">{t(rail ? 'home.near.myStation' : 'home.near.myStop')}</span>
    </div>
  );
}
