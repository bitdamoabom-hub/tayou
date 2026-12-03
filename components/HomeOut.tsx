'use client';
// 외출 홈 (docs/superpowers/specs/2026-12-04-outing-home-design.md): 어디 가세요?, then the stops near me with their buses (HomeStops) —
// or, with a place picked, the ways there (HomeTrip).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bus, Clock, MapPin, Search, TrainFront, X } from 'lucide-react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Direction, DirStop, DirSubway } from '@/lib/directions.ts';
import { snapNear, type LatLng } from '@/lib/geo.ts';
import { walkSec } from '@/lib/direct-route.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { LINES, secondsLeft, type SubwayLine } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import type { GeoState } from '@/lib/nearby.ts';
import { readRecent, saveRecent } from '@/lib/recent-places.ts';
import type { Place } from '@/lib/attractions.ts';
import HomeSearchSheet from './HomeSearchSheet.tsx';
import HomeStops, { useNearStops } from './HomeStops.tsx';
import HomeTrip from './HomeTrip.tsx';
import { leaveSheet } from './Sheet.tsx';
import { stopPlace } from './search-rows.tsx';
import StationSheet, { type Station } from './StationSheet.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;
export const nearKey = (p: LatLng) => (q => `${q.lng},${q.lat}`)(snapNear(p)); // one CDN copy for the people around
export const wayHref = (near: string, w: Direction) => `/way?near=${near}&k=${encodeURIComponent(w.key)}`;
export const busUrl = (s: DirStop) => `/api/stations/${s.region}/${s.id}/arrivals`;
export const trainUrl = (s: DirSubway) => `/api/subway/arrivals?name=${encodeURIComponent(s.name)}`;

/** The ways from near (CDN a day): null while loading, none when it can't be loaded (offline too). */
export function useWays(near: string | null): Direction[] | null {
  const [ways, setWays] = useState<Direction[] | null>(null);
  useEffect(() => {
    setWays(null);
    if (!near) return;
    const c = new AbortController();
    fetch(`/api/places/directions?near=${near}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).then(d => setWays(d?.directions ?? []), () => c.signal.aborted || setWays([]));
    return () => c.abort();
  }, [near]);
  return ways;
}

type Live = Record<string, { d: any; at: number }>;
/** Live arrivals for these URLs while visible, each at its own pace: bus stops by arrivalPollMs (30 s, 60 s when every bus is over
 *  5 min away), stations every 30 s; a failed refresh keeps the last answer (d null = never loaded yet, still trying). */
export function useLive(urls: string[]): Live {
  const [live, setLive] = useState<Live>({});
  const key = [...new Set(urls)].sort().join('\n');
  useEffect(() => {
    const stops = (key ? key.split('\n') : []).map(u => pollVisible(async () => {
      const d = await fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (!d) { setLive(p => (p[u]?.d ? p : { ...p, [u]: { d: null, at: Date.now() } })); return 30_000; }
      const at = dataTime(Date.now(), d.age);
      setLive(p => ({ ...p, [u]: { d, at } }));
      return d.arrivals ? arrivalPollMs(d.arrivals) : 30_000;
    }));
    return () => { stops.forEach(stop => stop()); setLive({}); }; // picked again later: never the old minutes
  }, [key]);
  return live;
}

export type BusNow = { a: Arrival; sec: number };
/** The way's buses at its stop, soonest first (undefined = not loaded yet). */
export function busesOf(w: Direction, live: Live, now: number): BusNow[] | undefined {
  const l = live[busUrl(w.stop)];
  if (!l) return undefined;
  const ids = new Set(w.routes.map(r => r.id));
  return ((l.d?.arrivals ?? []) as Arrival[]).filter(a => ids.has(String(a.routeId)) && a.predictTimeSec1 !== null)
    .map(a => ({ a, sec: secLeft(a.predictTimeSec1!, l.at, now) })).sort((x, y) => x.sec - y.sec);
}
export type TrainNow = { sec: number; dest: string };
/** The way's trains (its line, toward its hub), soonest first (undefined = not loaded yet). */
export function trainsOf(s: DirSubway, live: Live, now: number): TrainNow[] | undefined {
  const l = live[trainUrl(s)];
  if (!l) return undefined;
  const line = ((l.d?.lines ?? []) as SubwayLine[]).find(x => x.id === s.line);
  const dir = line?.directions.find(d => d.updn === s.updn); // headings differ ("회현(남대문시장)" in the graph, "회현" in the feed)
  return (dir?.trains ?? []).flatMap(t => { const x = secondsLeft(t, now); return x.sec !== null && !x.stale ? [{ sec: x.sec, dest: t.dest }] : []; })
    .sort((a, b) => a.sec - b.sec);
}

export const whenText = (sec: number, t: Tr) => (sec < 60 ? t('home.soon') : t('home.out.in', { n: Math.round(sec / 60) }));
export const walkMin = (m: number) => Math.max(1, Math.round(walkSec(m) / 60));
/** "길 건너 · 도보 3분" / "이쪽 · 도보 2분"; no facing stop known: "명동역7번출구 · 도보 1분". */
export const stopWhere = (s: DirStop, t: Tr) => s.across == null ? t('home.out.at', { name: stopLabel(s.name), n: walkMin(s.d) })
  : t(s.across ? 'home.out.across' : 'home.out.here', { n: walkMin(s.d) });
/** "1번 출구 · 도보 2분" (the exit nearest me), else "명동역 · 도보 5분". */
export const stationWhere = (s: DirSubway, t: Tr, lang: Lang) => s.exit ? t('home.out.exit', { no: s.exit, n: walkMin(s.d) })
  : t('home.out.at', { name: stationLabel(s.name, lang), n: walkMin(s.d) });
/** "604번"; "9007성남" as it is. */
export const busNo = (no: string, t: Tr) => (/\d$/.test(no) ? t('home.out.busNo', { no }) : no);
export const lineName = (s: DirSubway) => LINES[s.line]?.name ?? '';
/** "공덕·삼각지 방면": where the stop's name is shown beside it. */
export const wayTo = (w: Direction, t: Tr, lang: Lang) => t('home.dir.way', { name: w.hubs.map(h => hubLabel(h, lang)).join('·') });
/** On its own (chips, the screen's title): the same hubs from another stop too → "… 방면 · 명동역.세종호텔". */
export function wayName(w: Direction, ways: Direction[], t: Tr, lang: Lang) {
  const name = wayTo(w, t, lang);
  return ways.some(x => x !== w && wayTo(x, t, lang) === name) ? `${name} · ${stopLabel(w.stop.name)}` : name;
}

const RECENT = 3;

/** pos null: no location yet — the same frame, asking for it (geo.state 'unknown' = still finding out). */
export default function HomeOut({ pos, geo, onEmpty }: { pos: LatLng | null; geo: { state: GeoState; ask: () => void }; onEmpty: () => void }) {
  const t = useT();
  const stops = useNearStops(pos ? nearKey(pos) : null);
  const [stop, setStop] = useState<Station | null>(null); // the stop's sheet, over the home
  const [find, setFind] = useState(false); // the search sheet
  const [recent, setRecent] = useState<Place[]>([]);
  useEffect(() => { setRecent(readRecent().slice(0, RECENT)); }, []);
  const [dest, setDest] = useState<Place | null>(null); // where I'm going: its ways in place of the stops
  useEffect(() => { if (stops && !stops.length && !dest && !find) onEmpty(); }, [stops, dest, find]); // eslint-disable-line react-hooks/exhaustive-deps -- onEmpty is a setter
  const go = (p: Place) => {
    setRecent(saveRecent(p).slice(0, RECENT));
    if (!pos) return leaveSheet(() => { location.href = mapTo(p); }); // from where? the map asks
    setDest(p); setFind(false); setStop(null);
  };
  return (
    <section className="ho" aria-label={t('home.mode.out')}>
      <div className="ho-top">
        <button type="button" className="ho-search" onClick={() => setFind(true)}>
          {dest ? <><MapPin size={20} aria-hidden /><b className="ellipsis">{dest.name}</b></> : <><Search size={20} aria-hidden /><span>{t('home.out.ask')}</span></>}
        </button>
        {dest && <button type="button" className="ho-x" onClick={() => setDest(null)} aria-label={t('home.trip.clear')}><X size={20} aria-hidden /></button>}
      </div>
      {!dest && recent.length > 0 && (
        <div className="ho-recent" role="group" aria-label={t('route.recent')}>
          {recent.map(p => <button key={p.id} type="button" onClick={() => go(p)}><Clock size={14} aria-hidden /><span className="ellipsis">{p.name}</span></button>)}
        </div>
      )}
      {!pos ? (geo.state === 'unknown' ? <div className="skeleton ho-skel" /> : geo.state === 'denied' || geo.state === 'unsupported' ? (
        <div className="ho-noloc">
          <b>{t('home.pick.locOff')}</b>
          <p>{t('home.out.denied')}</p>
          <div className="ho-noloc-btns">
            <Link className="btn" href="/map?find=1"><Bus size={16} aria-hidden /> {t('home.pick.findStop')}</Link>
            <Link className="btn ghost" href="/subway"><TrainFront size={16} aria-hidden /> {t('home.pick.findStation')}</Link>
          </div>
        </div>
      ) : (
        <div className="ho-noloc">
          <p>{t('home.out.noPos')}</p>
          <button type="button" className="btn" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t('home.out.allow')}</button>
        </div>
      ))
      : dest ? <HomeTrip key={dest.id} from={pos} to={dest} />
      : stops === null ? <div className="skeleton ho-skel" /> : stops.length > 0 && <HomeStops me={pos} stops={stops} paused={!!stop || find} onOpen={setStop} />}
      {find && <HomeSearchSheet me={pos} onDest={go} onStop={s => { setFind(false); setStop(s); }} onClose={() => setFind(false)} />}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} onDirections={() => go(stopPlace(stop, t))} />}
    </section>
  );
}
