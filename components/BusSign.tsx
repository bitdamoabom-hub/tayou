'use client';
// 버스 정류장 화면's panel: the picked bus in its type's colour, its road with the real stop names and the buses on it, when to leave on
// foot, and what it is like inside. Places and words: lib/bus-sign.ts. Design: docs/design/bus-samples-2026-12-24 (1. 내 버스 노선)
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronRight, Footprints, Megaphone } from 'lucide-react';
import type { Arrival } from '@/lib/alert-logic.ts';
import { busSpot, roadNames, roadStops, roadX, rowAt, stopLines, type BusWord } from '@/lib/bus-sign.ts';
import { crowdAdvice } from '@/lib/crowd-advice.ts';
import type { Favorite } from '@/lib/favorites.ts';
import { buzz } from '@/lib/haptics.ts';
import type { MyBusPick } from '@/lib/my-bus.ts';
import { routeParts, type Tone } from '@/lib/near-stops.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { toneVars } from '@/lib/subway-sign.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { walkWithWeather } from '@/lib/weather.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import { BigTime } from './SignParts.tsx';
import type { BusLine } from './useBusLine.ts';
import { useAccessible } from './useAccessible.ts';
import { minText, useDeparture, VERDICT } from './useDeparture.ts';

export const PANEL: Record<Tone, string> = { blue: '#2b6cd8', green: '#1c8450', red: '#cf3d49' };
const CROWD: Key[] = ['home.crowd1', 'home.crowd2', 'home.crowd3', 'home.crowd4']; // crowd 1~4
const WORD = { 진입: 'subway.sign.in', 도착: 'subway.sign.at', 출발: 'subway.sign.out' } as const;

/** "7007남양주": the number, and its town small. */
export function RouteNo({ no }: { no: string }) {
  const [n, town] = routeParts(no);
  return <>{n}{town && <small>{town}</small>}</>;
}

/** The small bus on the road (사용법 draws it too). */
export const BusShape = () => (
  <div className="sw-body">
    <i className="sw-beam" />
    <svg viewBox="0 0 32 13">
      <path className="bd" d="M2.5 0H28Q31 0 31.5 3.5L32 8.5Q32 11 29.5 11H2.5Q0 11 0 8.5V2.5Q0 0 2.5 0Z" />
      <g className="gl"><rect x="2.5" y="2.3" width="5.5" height="4" rx=".8" /><rect x="9" y="2.3" width="5.5" height="4" rx=".8" /><rect x="15.5" y="2.3" width="5.5" height="4" rx=".8" /><rect x="22.3" y="2.3" width="3.4" height="7" rx=".7" /><path d="M27 2.3H29Q29.8 2.5 30.2 6.3H27Z" /></g>
      <circle className="wh" cx="7" cy="11" r="1.9" /><circle className="wh" cx="25" cy="11" r="1.9" />
    </svg>
  </div>
);

type Props = { stop: Favorite; pick: MyBusPick; line: BusLine; time: string; next: string | null; fetchedAt: Date; paid: boolean;
  reports: { text: string; tone: string }[]; onWalk: () => void; onView: () => void; onReport: () => void };

export default function BusSign({ stop, pick, line, time, next, fetchedAt, paid, reports, onWalk, onView, onReport }: Props) {
  const t = useT(), lang = useLang();
  const [accessible] = useAccessible();
  const a = pick.arrival, { bus, mine, stops } = line;

  const baseWalk = stop.walkMin ?? pick.alert?.lead_min ?? null;
  const weather = useWeather(paid ? stop : null); // 걸음 보정 is paid (free after launch shows the weather on home only)
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, weather, t);
  const { band, v, band2, v2, key } = useDeparture(a, walkMin, fetchedAt); // re-renders every second: the buses move with it

  // One buzz + flash when it's a stop away, once per bus (the screen must be open: no background work on the web).
  const [flash, setFlash] = useState(false);
  const buzzed = useRef(new Set<string>());
  useEffect(() => {
    if (a.locationNo1 === null || a.locationNo1 > 1 || buzzed.current.has(key)) return;
    buzzed.current.add(key);
    buzz(200); setFlash(true);
  }, [a.locationNo1, key]);
  // Its own effect: a refetch or a new bus mid-flash must not cancel the timer and leave the class stuck on.
  useEffect(() => { if (!flash) return; const x = setTimeout(() => setFlash(false), 1300); return () => clearTimeout(x); }, [flash]);

  const now = Date.now();
  type Drawn = { key: string; rel: number; state: BusWord; sel: boolean };
  const guess = (loc: number | null, k: string, sel: boolean): Drawn[] => (loc === null ? [] : [{ key: k, rel: -Math.max(0.5, loc - 0.4), state: null, sel }]);
  const seen: Drawn[] = mine === null ? [] : line.tracks.map(x => ({ key: x.plate, ...busSpot(rowAt(x, now, line.perStop, mine), mine), sel: x.plate === bus?.plate }));
  // no feed (out of quota, not in yet) or it doesn't have this bus: where the arrival says it is
  const all = bus ? seen : [...seen, ...guess(a.locationNo1, 'first', true), ...(line.tracks.length ? [] : guess(a.locationNo2, 'second', false))];
  const n = roadStops(all.find(x => x.sel)?.rel ?? null);
  const drawn = all.filter(x => x.rel > -(n + 0.3) && x.rel < 1.2);

  // "다음 차가 나아요" (paid at launch): crowding from positions (the bus after mine in the list), seats from the arrival.
  const advice = paid && band ? crowdAdvice({ eta: band.eta, crowd: bus?.crowd ?? null, seats: a.remainSeatCnt1 },
    band2 ? { eta: band2.eta, crowd: line.second?.crowd ?? null, seats: a.remainSeatCnt2 } : null, walkMin ? walkMin * 60 : null, t) : null;
  const why = pick.reason === 'alert' ? t('home.bus.alertAt', { h: Number(pick.alert!.start_time.slice(0, 2)) }) : pick.reason === 'pinned' ? t('home.bus.pinned') : null;
  const facts = [
    line.here ? t('bus.sign.open') : a.locationNo1 ? t('bus.stopsAway', { n: a.locationNo1 }) : null,
    next && t('bus.sign.next', { time: next }),
    a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 ? t('bus.my.seats', { n: a.remainSeatCnt1 }) : null,
    bus?.crowd && CROWD[bus.crowd - 1] ? t(CROWD[bus.crowd - 1]) : null,
  ].filter(Boolean) as string[];

  return (
    <section className={`sw-panel bs-panel${flash ? ' flash-once' : ''}`} style={toneVars(PANEL[a.tone ?? 'blue'], 0.8) as CSSProperties} aria-label={t('bus.route', { route: a.routeName })}>
      <div className="bs-top">
        <div><h2><RouteNo no={a.routeName} /></h2><p>{[why, a.routeDestName && t('bus.dir', { dir: stopLabel(a.routeDestName) })].filter(Boolean).join(' · ')}</p></div>
        <BigTime text={time} />
      </div>
      <div className="bs-road" aria-hidden="true">
        <i className="bs-rail" />
        {stops && mine !== null && roadNames(stops, mine, n).map(({ rel, name }) => (
          <Fragment key={rel}>
            <i className={`sw-dot${name || rel > 0 ? '' : ' skip'}`} style={{ left: `${roadX(rel, n)}%` }} />
            {name && <span className="bs-nm" style={{ left: `${roadX(rel, n)}%` }}>{(lang === 'ko' ? stopLines(name) : [stopLabel(name)]).map((x, i) => <Fragment key={i}>{i > 0 && <br />}{x}</Fragment>)}</span>}
          </Fragment>
        ))}
        <i className={`bs-mine${drawn.some(x => x.state === '도착') ? ' on' : ''}`} style={{ left: `${roadX(0, n)}%` }} />
        <span className="bs-nm me" style={{ left: `${roadX(0, n)}%` }}>{t('bus.view.mine')}</span>
        {drawn.map(x => (
          <div key={x.key} className={`bs-bus${x.state === '도착' ? ' open' : ''}${x.sel ? ' sel' : ''}`} style={{ left: `${roadX(x.rel, n)}%` }}>
            <BusShape />
            {x.state && <b className="sw-tag">{t(WORD[x.state])}</b>}
          </div>
        ))}
      </div>

      {band && (
        <button type="button" className={`bs-walk ${v?.kind ?? ''}`} onClick={onWalk} aria-label={walkMin && v ? `${t('home.bus.walkLabel', { n: walkMin })}. ${VERDICT[v.kind](v, t)}` : undefined}>
          <Footprints size={18} strokeWidth={1.75} aria-hidden />
          {walkMin && v ? (
            <span>
              <b>{VERDICT[v.kind](v, t)}</b>
              <small>{wx ? `${wx} · ${t('home.walkWx', { from: baseWalk ?? '', to: walkMin })}` : t('home.walk', { n: walkMin })}{v2 && ` · ${t('home.bus.nextBus', { t: minText(band2!.eta, t), v: VERDICT[v2.kind](v2, t) })}`}</small>
            </span>
          ) : <span>{t('home.walkUnset')}</span>}
        </button>
      )}
      <div className="bs-facts">
        <p>
          {facts.map((f, i) => <span key={i}>{f}</span>)}
          {bus?.low && <span className={accessible ? 'low' : undefined}>{t('bus.sign.low')}</span>}
          {reports.map(r => <span key={r.text} className={`rp-chip ${r.tone}`}>{r.text}</span>)}
          {advice && <span className="wide">{advice.text}</span>}
        </p>
        <button type="button" onClick={onReport}><Megaphone size={16} strokeWidth={1.75} aria-hidden /> {t('bus.report')}</button>
        <button type="button" onClick={onView}>{t('bus.sign.line')}<ChevronRight size={16} strokeWidth={1.75} aria-hidden /></button>
      </div>
    </section>
  );
}
