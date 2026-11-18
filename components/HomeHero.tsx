'use client';
// Home header: the cyan "지금 나가면" block — one bus or train (lib/home-hero.ts picks which), with a 자동·버스·지하철 switch.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { BAR, barFill, type HeroMode } from '@/lib/home-hero.ts';
import { crowdAdvice } from '@/lib/crowd-advice.ts';
import { walkWithWeather, type Weather } from '@/lib/weather.ts';
import { useDeparture, VERDICT } from './MyBusHero.tsx';

/** sec is as of `at` (epoch ms); the header counts it down. */
export type HeroItem = {
  kind: 'bus' | 'subway'; sec: number | null; at: number; stops: number | null;
  place: string; badge: string; color: string; left: string; mine: string; href: string;
};

const MODES: { mode: HeroMode; label: string; ico?: string }[] = [
  { mode: 'auto', label: '자동' }, { mode: 'bus', label: '버스', ico: '🚌' }, { mode: 'subway', label: '지하철', ico: '🚇' },
];

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** "걸어서 N분 · 지금 나가세요" for a favorite stop's bus (same verdict as the bus screen). */
export function HeroVerdict({ a, walkMin: baseWalk, at, paid, weather }: { a: Arrival; walkMin: number | null; at: Date; paid: boolean; weather: Weather | null }) {
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, paid ? weather : null);
  const { v, band, band2 } = useDeparture(a, walkMin, at);
  // Home has no bus positions: seats only (the bus screen also weighs crowding).
  const advice = paid && band ? crowdAdvice({ eta: band.eta, crowd: null, seats: a.remainSeatCnt1 },
    band2 ? { eta: band2.eta, crowd: null, seats: a.remainSeatCnt2 } : null, walkMin ? walkMin * 60 : null) : null;
  return (
    <>
      <div className={`hh-verdict ${v?.kind ?? 'unset'}`}>
        {walkMin && v ? <>{wx ? <>{wx} · 걸어서 {baseWalk}→{walkMin}분</> : <>걸어서 {walkMin}분</>} · <b>{VERDICT[v.kind](v)}</b></> : <>걸음 시간을 정하면 언제 나갈지 알려 드려요 ›</>}
      </div>
      {advice && <div className="hh-advice">💺 {advice.text}</div>}
    </>
  );
}

export default function HomeHero({ item, mode, onMode, showSwitch, empty, tag, weather, children }: {
  item: HeroItem | null | undefined; mode: HeroMode; onMode: (m: HeroMode) => void; showSwitch: boolean; empty: ReactNode;
  tag?: string; // the routine in effect, e.g. "출근 · 07:30–09:00"
  weather?: string; // weatherText(), shown with "기상청" (공공누리 제1유형)
  children?: ReactNode;
}) {
  const now = useNow(10_000);
  const sec = item && item.sec !== null ? Math.max(0, item.sec - (now - item.at) / 1000) : null;
  const fill = item ? barFill(item.stops) : 0;
  return (
    <header className="hh">
      <div className="hh-top">
        <span className="hh-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
        {showSwitch && (
          <div className="hh-seg" role="group" aria-label="위에 보여 줄 교통수단">
            {MODES.map(m => (
              <button key={m.mode} type="button" aria-pressed={mode === m.mode} onClick={() => onMode(m.mode)}>
                {m.ico && <span aria-hidden>{m.ico}</span>}{m.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {(tag || weather) && (
        <div className="hh-meta">
          {tag && <span className="hh-tag">⏰ {tag}</span>}
          {weather && <span className="hh-wx">{weather} <small>날씨: 기상청</small></span>}
        </div>
      )}
      {item === undefined ? <div className="skeleton hh-skel" />
        : item === null ? <div className="hh-empty">{empty}</div>
        : (
          <Link className="hh-main" href={item.href}>
            <div className="hh-sub">지금 나가면 · {item.place}</div>
            <div className="hh-row">
              <span className="hh-badge" style={{ background: item.color }}>{item.badge}</span>
              <span className="hh-num">
                {sec === null ? <span>정보 없음</span> : sec < 60 ? <b className="soon">곧 도착</b> : <><b>{Math.round(sec / 60)}</b><span>분</span></>}
              </span>
            </div>
            <div className="hh-bar" aria-hidden>
              {Array.from({ length: BAR }, (_, i) => <i key={i} className={i >= BAR - fill ? (i === BAR - fill ? 'on head' : 'on') : undefined} />)}
            </div>
            <div className="hh-foot"><span>{item.left}</span><b>{item.mine}</b></div>
            {children}
          </Link>
        )}
    </header>
  );
}
