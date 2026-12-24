'use client';
// 출근 모드 (docs/tayou-ux-redesign-plan.md 시나리오 A; 시안 "홈 · 출근 모드"): while a commute Routine is in effect, the card under
// the sky says whether to leave now for the routine's bus (or when its train comes), with the quick alert one tap away.
import type { ReactNode } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { walkWithWeather, type Weather } from '@/lib/weather.ts';
import { useNow } from '@/lib/use-now.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { minText, useDeparture, VERDICT } from './useDeparture.ts';
import type { HeroItem } from './HomeHero.tsx';
import Tick from './Tick.tsx';

type Props = {
  item: HeroItem;
  title: string; // "출근 · 과천청사역"
  until: string; // "09:00까지"
  bus: { a: Arrival; walkMin: number | null; at: Date } | null; // the bus to judge "지금 나가세요" by; null for a train
  paid: boolean; weather: Weather | null;
  missed: string | null; // "놓치면 다음 14분"
  later: string | null; // "18:30부터 퇴근으로 자동으로 바뀌어요"
  action: ReactNode;
};

export default function HomeCommute({ item, title, until, bus, paid, weather, missed, later, action }: Props) {
  const t = useT();
  const now = useNow(10_000);
  const sec = item.sec === null ? null : Math.max(0, item.sec - (now - item.at) / 1000);
  const when = sec === null ? t('home.noInfo') : minText(sec, t);
  return (
    <div className="cmt">
      <div className="cmt-top"><span>{title}</span><span>{until}</span></div>
      {bus ? <Verdict {...bus} paid={paid} weather={weather} fallback={when} /> : <div className="cmt-big"><Tick>{when}</Tick></div>}
      <Link className="cmt-ride" href={item.href}>
        <span className={`hh-badge${item.color ? '' : ' bus'}`} style={item.color ? { background: item.color } : undefined}>{item.badge}</span>
        <span className="cmt-when"><b><Tick>{when}</Tick></b><small>{item.place}{item.left ? ` · ${item.left}` : ''}</small></span>
        <span className="cmt-more" aria-hidden>›</span>
      </Link>
      {missed && <p className="cmt-line">{missed}</p>}
      {action && <div className="cmt-act">{action}</div>}
      {later && <p className="cmt-line faint">{later}</p>}
    </div>
  );
}

/** Big "지금 나가세요" (same verdict as the bus screen) and the walk under it; no walk time set → the minutes, and how to get the verdict. */
function Verdict({ a, walkMin: baseWalk, at, paid, weather, fallback }: { a: Arrival; walkMin: number | null; at: Date; paid: boolean; weather: Weather | null; fallback: string }) {
  const t = useT();
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, paid ? weather : null, t);
  const { v } = useDeparture(a, walkMin, at);
  return (
    <>
      <div className={`cmt-big ${v?.kind ?? ''}`}>{v ? VERDICT[v.kind](v, t) : <Tick>{fallback}</Tick>}</div>
      <p className="cmt-walk">
        {!walkMin ? t('home.walkUnset') : wx ? <>{wx} · <em>{t('home.walkWx', { from: baseWalk ?? '', to: walkMin })}</em></> : t('home.walk', { n: walkMin })}
      </p>
    </>
  );
}
