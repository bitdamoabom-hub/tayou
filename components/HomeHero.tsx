'use client';
// Home header: the cyan "지금 나가면" block — one bus or train (lib/home-hero.ts picks which), with a 자동·버스·지하철 switch.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { BAR, barFill, type HeroMode } from '@/lib/home-hero.ts';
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
export function HeroVerdict({ a, walkMin, at }: { a: Arrival; walkMin: number | null; at: Date }) {
  const { v } = useDeparture(a, walkMin, at);
  return (
    <div className={`hero-verdict ${v?.kind ?? 'unset'}`}>
      {walkMin && v ? <>걸어서 {walkMin}분 · <b>{VERDICT[v.kind](v)}</b></> : <>걸음 시간을 정하면 언제 나갈지 알려 드려요 ›</>}
    </div>
  );
}

export default function HomeHero({ item, mode, onMode, showSwitch, empty, children }: {
  item: HeroItem | null | undefined; mode: HeroMode; onMode: (m: HeroMode) => void; showSwitch: boolean; empty: ReactNode; children?: ReactNode;
}) {
  const now = useNow(10_000);
  const sec = item && item.sec !== null ? Math.max(0, item.sec - (now - item.at) / 1000) : null;
  const fill = item ? barFill(item.stops) : 0;
  return (
    <header className="hero">
      <div className="hero-top">
        <span className="hero-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
        {showSwitch && (
          <div className="hero-seg" role="group" aria-label="위에 보여 줄 교통수단">
            {MODES.map(m => (
              <button key={m.mode} type="button" aria-pressed={mode === m.mode} onClick={() => onMode(m.mode)}>
                {m.ico && <span aria-hidden>{m.ico}</span>}{m.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {item === undefined ? <div className="skeleton hero-skel" />
        : item === null ? <div className="hero-empty">{empty}</div>
        : (
          <Link className="hero-main" href={item.href}>
            <div className="hero-sub">지금 나가면 · {item.place}</div>
            <div className="hero-row">
              <span className="hero-badge" style={{ background: item.color }}>{item.badge}</span>
              <span className="hero-num">
                {sec === null ? <span>정보 없음</span> : sec < 60 ? <b className="soon">곧 도착</b> : <><b>{Math.round(sec / 60)}</b><span>분</span></>}
              </span>
            </div>
            <div className="hero-bar" aria-hidden>
              {Array.from({ length: BAR }, (_, i) => <i key={i} className={i >= BAR - fill ? (i === BAR - fill ? 'on head' : 'on') : undefined} />)}
            </div>
            <div className="hero-foot"><span>{item.left}</span><b>{item.mine}</b></div>
            {children}
          </Link>
        )}
    </header>
  );
}
