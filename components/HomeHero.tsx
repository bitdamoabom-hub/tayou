'use client';
// Home header: a Seoul skyline whose sky follows the time of day (lib/sky-scene.ts) and the 기상청 실황, a greeting, the
// temperature; then a card hanging off the sky with one bus or train (lib/home-hero.ts picks which) and a 버스·지하철 switch.
// Design: docs/design/home-a-daynight.html
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { barFill, barSegs, type HeroMode } from '@/lib/home-hero.ts';
import { crowdAdvice } from '@/lib/crowd-advice.ts';
import { walkWithWeather, weatherWord, type Weather } from '@/lib/weather.ts';
import { greeting, sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import { staleLabel } from '@/lib/stale.ts';
import { useNow } from '@/lib/use-now.ts';
import { useDeparture, VERDICT } from './MyBusHero.tsx';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

/** sec is as of `at` (epoch ms); the header counts it down. color '' = a bus (brand badge). */
export type HeroItem = {
  kind: 'bus' | 'subway'; sec: number | null; at: number; stops: number | null;
  place: string; badge: string; color: string; left: string; href: string;
  next: { key: string; badge: string; color: string; t: string; s: string }[]; // the next arrivals at the same place
};

const KINDS: { kind: 'bus' | 'subway'; label: Key }[] = [{ kind: 'bus', label: 'home.hero.bus' }, { kind: 'subway', label: 'home.hero.subway' }];

/** "걸어서 N분 · 지금 나가세요" for a favorite stop's bus (same verdict as the bus screen). */
export function HeroVerdict({ a, walkMin: baseWalk, at, paid, weather }: { a: Arrival; walkMin: number | null; at: Date; paid: boolean; weather: Weather | null }) {
  const t = useT();
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, paid ? weather : null, t);
  const { v, band, band2 } = useDeparture(a, walkMin, at);
  // Home has no bus positions: seats only (the bus screen also weighs crowding).
  const advice = paid && band ? crowdAdvice({ eta: band.eta, crowd: null, seats: a.remainSeatCnt1 },
    band2 ? { eta: band2.eta, crowd: null, seats: a.remainSeatCnt2 } : null, walkMin ? walkMin * 60 : null, t) : null;
  return (
    <>
      <div className={`hh-verdict ${v?.kind ?? 'unset'}`}>
        {walkMin && v ? <>{wx ? <>{wx} · {t('home.walkWx', { from: baseWalk ?? '', to: walkMin })}</> : t('home.walk', { n: walkMin })} · <b>{VERDICT[v.kind](v, t)}</b></> : <>{t('home.walkUnset')} ›</>}
      </div>
      {advice && <div className="hh-advice">💺 {advice.text}</div>}
    </>
  );
}

export default function HomeHero({ item, mode, onMode, showSwitch, empty, sub, lastSoon, weather, action, chips, commute, out, children }: {
  item: HeroItem | null | undefined; mode: HeroMode; onMode: (m: HeroMode) => void; showSwitch: boolean; empty: ReactNode;
  sub?: string; // under the greeting: the routine in effect, or tonight's last train
  lastSoon: boolean; // a 막차 alert's train is tonight: the night greeting says so
  weather: Weather | null; // shown with "기상청" (공공누리 제1유형)
  action?: ReactNode;
  chips?: ReactNode; // 출근 · 외출 (a commute Routine is in effect)
  commute?: ReactNode; // 출근 모드: the card's whole content (components/HomeCommute.tsx)
  out?: ReactNode; // 외출: in place of the card (components/HomeDirections.tsx)
  children?: ReactNode;
}) {
  const t = useT();
  const now = useNow(10_000);
  // The scene is the phone's clock, set after mount: the server's render (prerendered, any hour) must not pick it.
  const [scene, setScene] = useState<Scene | null>(null);
  useEffect(() => setScene(sceneAt(new Date(now))), [now]);
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? skySvg(scene, wx) : ''), [scene, wx]);
  const [hi1, hi2] = greeting(scene ?? 'night', lastSoon, t);
  const word = weather && weatherWord(weather, t);
  const sec = item && item.sec !== null ? Math.max(0, item.sec - (now - item.at) / 1000) : null;
  const fill = item ? barFill(item.stops) : 0;
  const stale = item ? staleLabel(item.at, now, t) : null; // refreshes failing: "1분 전 정보" until the value is dropped
  return (
    <>
      <header className={`hh${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {/* our own drawing (lib/sky-svg.ts): numbers only, no outside text */}
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="hh-top">
          <span className="hh-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
          {weather && (
            <div className="hh-wx">
              <b>{Math.round(weather.t1h) || 0}°</b>
              {word && <span>{word}</span>}
              <small>{t('home.hero.wxSrc')}</small>
            </div>
          )}
        </div>
        <div className="hh-hello">
          <h1 style={scene ? undefined : { visibility: 'hidden' }}>{hi1}<br />{hi2}</h1>
          {sub && <p>{sub}</p>}
          {chips}
        </div>
      </header>
      {out ?? <section className={`hh-card${commute ? ' commute' : ''}`} aria-label={t('home.hero.label')}>
        {commute ? commute : <>
        {showSwitch && (
          <div className="hh-tabs" role="group" aria-label={t('home.hero.switchLabel')}>
            {KINDS.map(k => (
              <button key={k.kind} type="button" aria-pressed={(item?.kind ?? (mode === 'auto' ? null : mode)) === k.kind} onClick={() => onMode(k.kind)}>{t(k.label)}</button>
            ))}
            {mode !== 'auto' && <button type="button" className="hh-auto" onClick={() => onMode('auto')} aria-label={t('home.hero.autoLabel')}>{t('home.hero.auto')}</button>}
          </div>
        )}
        {item === undefined ? <div className="skeleton hh-skel" />
          : item === null ? <div className="hh-empty">{empty}</div>
          : (
            <>
              <Link className="hh-main" href={item.href}>
                <div className="hh-stop"><b>{item.place}</b>
                  {stale ? <span className="hh-stale">{stale}</span> : <span>{t('home.hero.more')}</span>}</div>
                <div className="hh-row">
                  <span className={`hh-badge${item.color ? '' : ' bus'}`} style={item.color ? { background: item.color } : undefined}>{item.badge}</span>
                  <span className="hh-num">
                    {sec === null ? <span>{t('home.noInfo')}</span> : sec < 60 ? <b className="soon">{t('home.soon')}</b> : <><b>{Math.round(sec / 60)}</b><span>{t('home.minUnit')}</span></>}
                  </span>
                  <span className="hh-left">{item.left}</span>
                </div>
                <div className="hh-bar" aria-hidden>
                  {barSegs(fill).map((c, i) => <i key={i} className={c || undefined} />)}
                </div>
                {children}
              </Link>
              {action && <div className="hh-act">{action}</div>}
              {item.next.length > 0 && (
                <ul className="hh-next">
                  {item.next.map(n => (
                    <li key={n.key}>
                      <span className={`hh-badge sm${n.color ? '' : ' bus'}`} style={n.color ? { background: n.color } : undefined}>{n.badge}</span>
                      <b>{n.t}</b><span>{n.s}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>}
      </section>}
    </>
  );
}
