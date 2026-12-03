'use client';
// 외출 홈 (시안 "홈 · 외출 모드", HomeOut.dc.html): 어디 가세요?, the ways from here as chips (lib/directions.ts), then each way's soonest
// bus and train — the picked way open with both side by side, the rest one line each; a way opens its own screen (WayView).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bus, ChevronRight, Search, TrainFront } from 'lucide-react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Direction, DirStop, DirSubway } from '@/lib/directions.ts';
import { snapNear, type LatLng } from '@/lib/geo.ts';
import { walkSec } from '@/lib/direct-route.ts';
import { pollVisible } from '@/lib/poll.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { LINES, secondsLeft, type SubwayLine } from '@/lib/subway.ts';
import { stationLabel, stationName } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import Tick from './Tick.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;
export const nearKey = (p: LatLng) => (q => `${q.lng},${q.lat}`)(snapNear(p)); // one CDN copy for the people around
export const wayHref = (near: string, w: Direction) => `/way?near=${near}&k=${encodeURIComponent(w.key)}`;
export const busUrl = (s: DirStop) => `/api/stations/${s.region}/${s.id}/arrivals`;
export const trainUrl = (s: DirSubway) => `/api/subway/arrivals?name=${encodeURIComponent(s.name)}`;

/** The ways from near (CDN a day): null while loading. */
export function useWays(near: string | null): Direction[] | null {
  const [ways, setWays] = useState<Direction[] | null>(null);
  useEffect(() => {
    setWays(null);
    if (!near) return;
    const c = new AbortController();
    fetch(`/api/places/directions?near=${near}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).then(d => setWays(d?.directions ?? []), () => {});
    return () => c.abort();
  }, [near]);
  return ways;
}

type Live = Record<string, { d: any; at: number }>;
/** Live arrivals for these URLs (bus stops, stations), every 30 s while visible; a failed refresh keeps the last answer. */
export function useLive(urls: string[]): Live {
  const [live, setLive] = useState<Live>({});
  const key = [...new Set(urls)].sort().join('\n');
  useEffect(() => {
    const list = key ? key.split('\n') : [];
    if (!list.length) return;
    return pollVisible(async () => {
      const got = await Promise.all(list.map(u => fetch(u).then(r => (r.ok ? r.json() : null), () => null)));
      const now = Date.now();
      setLive(p => ({ ...p, ...Object.fromEntries(list.flatMap((u, i) => (got[i] ? [[u, { d: got[i], at: dataTime(now, got[i].age) }]] : []))) }));
      return 30_000;
    });
  }, [key]);
  return live;
}

export type BusNow = { a: Arrival; sec: number };
/** The way's buses at its stop, soonest first (undefined = not loaded yet). */
export function busesOf(w: Direction, live: Live, now: number): BusNow[] | undefined {
  const l = live[busUrl(w.stop)];
  if (!l) return undefined;
  const ids = new Set(w.routes.map(r => r.id));
  return (l.d.arrivals as Arrival[]).filter(a => ids.has(String(a.routeId)) && a.predictTimeSec1 !== null)
    .map(a => ({ a, sec: secLeft(a.predictTimeSec1!, l.at, now) })).sort((x, y) => x.sec - y.sec);
}
export type TrainNow = { sec: number; dest: string };
/** The way's trains (its line, toward its hub), soonest first (undefined = not loaded yet). */
export function trainsOf(s: DirSubway, live: Live, now: number): TrainNow[] | undefined {
  const l = live[trainUrl(s)];
  if (!l) return undefined;
  const line = ((l.d.lines ?? []) as SubwayLine[]).find(x => x.id === s.line);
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

export default function HomeOut({ pos, onEmpty }: { pos: LatLng; onEmpty: () => void }) {
  const t = useT();
  const lang = useLang();
  const near = nearKey(pos);
  const ways = useWays(near);
  const [sel, setSel] = useState(0);
  useEffect(() => { setSel(0); if (ways && !ways.length) onEmpty(); }, [ways]); // eslint-disable-line react-hooks/exhaustive-deps -- onEmpty is a setter
  const now = useNow(10_000);
  const live = useLive((ways ?? []).flatMap(w => [busUrl(w.stop), ...(w.subway ? [trainUrl(w.subway)] : [])]));
  const name = (w: Direction) => t('home.dir.way', { name: w.hubs.map(h => hubLabel(h, lang)).join('·') });
  return (
    <section className="ho" aria-label={t('home.mode.out')}>
      <Link className="ho-search" href="/map?go=1"><Search size={20} aria-hidden /><span>{t('home.out.ask')}</span></Link>
      {ways === null ? <div className="skeleton ho-skel" /> : ways.length > 0 && <>
        <div className="ho-label">{t('home.dir.title')}</div>
        <div className="ho-chips" role="group" aria-label={t('home.dir.title')}>
          {ways.map((w, i) => <button key={w.key} type="button" aria-pressed={i === sel} onClick={() => setSel(i)}>{name(w)}</button>)}
          <Link className="ho-chip-all" href="/map">{t('home.out.all')}</Link>
        </div>
        <div className="ho-list">
        <div className="ho-head"><span>{t('home.out.soonest')}</span><small>{t('home.out.noOpposite')}</small></div>
        {[ways[sel] ?? ways[0], ...ways.filter((_, i) => i !== sel)].map((w, i) => {
          const buses = busesOf(w, live, now), trains = w.subway ? trainsOf(w.subway, live, now) : undefined;
          const b = buses?.[0], tr = trains?.[0];
          if (i === 0) return ( // the picked way, open
            <Link key={w.key} className="ho-way on" href={wayHref(near, w)}>
              <span className="ho-way-top"><b>{name(w)}</b><ChevronRight size={20} aria-hidden /></span>
              <span className="ho-tiles">
                <span className="ho-tile">
                  <span className="ho-tag bus"><Bus size={14} aria-hidden />{b ? busNo(b.a.routeName, t) : t('home.out.bus')}</span>
                  <b>{buses === undefined ? '…' : b ? <Tick>{whenText(b.sec, t)}</Tick> : t('home.out.none')}</b>
                  <small>{stopWhere(w.stop, t)}</small>
                </span>
                {w.subway && (
                  <span className="ho-tile">
                    <span className="ho-tag sub"><TrainFront size={14} aria-hidden />{lineName(w.subway)}</span>
                    <b>{trains === undefined ? '…' : tr ? <Tick>{whenText(tr.sec, t)}</Tick> : t('home.out.none')}</b>
                    <small>{stationWhere(w.subway, t, lang)}</small>
                  </span>
                )}
              </span>
            </Link>
          );
          // one line: the sooner of the two
          const useTrain = !!tr && (!b || tr.sec < b.sec);
          return (
            <Link key={w.key} className="ho-way" href={wayHref(near, w)}>
              <span className="ho-way-txt">
                <b>{name(w)}</b>
                <small>{useTrain ? `${t('home.out.train', { line: lineName(w.subway!), dest: tr!.dest })} ${whenText(tr!.sec, t)} · ${stationWhere(w.subway!, t, lang)}`
                  : b ? `${busNo(b.a.routeName, t)} ${whenText(b.sec, t)} · ${stopWhere(w.stop, t)}` : stopWhere(w.stop, t)}</small>
              </span>
              <ChevronRight size={20} aria-hidden />
            </Link>
          );
        })}
        </div>
      </>}
    </section>
  );
}

