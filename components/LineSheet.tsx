'use client';
// "노선 보기": one direction of a line drawn top (where trains come from) → bottom, trains moving between stations every second.
// Data: /api/subway/line (position feed, server memory 5 s). Movement between stations is estimated from the timetable
// (lib/subway-motion.ts). Plan: docs/superpowers/plans/2026-11-17-subway-moving-trains.md
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Sheet from './Sheet.tsx';
import { pollVisible } from '@/lib/poll.ts';
import { legPoint, type Leg } from '@/lib/subway-motion.ts';
import { secondsLeft, stationTitle, type SubwayDirection } from '@/lib/subway.ts';

const POLL_MS = 5_000; // the server keeps a line 5 s
const ROW = 56; // px per station row (keep in sync with .ls-row in globals.css)

type Train = { no: string; dest: string; express: boolean; itx: boolean; last: boolean; leg: Leg };
type View = { at: number; rows: string[]; express: number[] | null; special: boolean; mine: number; branches: { at: number; from: string }[]; trains: Train[] };

type Props = { lineId: string; color: string; station: string; directions: SubwayDirection[]; updn: string; onClose: () => void };

export default function LineSheet({ lineId, color, station, directions, updn: first, onClose }: Props) {
  const [updn, setUpdn] = useState(first);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const shown = useRef(new Map<string, number>()); // train → furthest row drawn: never move a train back (another server's older state)

  useEffect(() => {
    setView(null); setError(null); shown.current.clear();
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/subway/line?line=${lineId}&station=${encodeURIComponent(station)}&updn=${encodeURIComponent(updn)}`).catch(() => null);
      const d = r && (await r.json().catch(() => null));
      if (!alive) return null;
      if (r?.ok && d) { setView(d); setError(null); } else setError(d?.message ?? '열차 위치를 불러오지 못했어요.');
      return POLL_MS;
    });
    return () => { alive = false; stop(); };
  }, [lineId, station, updn, tick]);

  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 1000);
    return () => clearInterval(t);
  }, []);

  const dir = directions.find(d => d.updn === updn);
  const arrivals = (dir?.trains ?? []).map(t => ({ t, s: secondsLeft(t, now) })).filter(x => !x.s.stale);
  const place = (t: Train) => {
    const p = Math.max(legPoint(t.leg, now), shown.current.get(t.no) ?? -Infinity);
    shown.current.set(t.no, p);
    return p;
  };

  return (
    <Sheet label={`${stationTitle(station)} 노선 보기`} onClose={onClose} full>
      <div className="seg ls-tabs" role="tablist">
        {directions.map(d => (
          <button key={d.updn} role="tab" aria-pressed={d.updn === updn} onClick={() => setUpdn(d.updn)}>{d.heading} 방면</button>
        ))}
      </div>
      {error && !view && <p className="error">{error}</p>}
      {!view && !error && <div className="skeleton card-skel" />}
      {view && (
        <div className="ls" style={{ '--c': color, height: view.rows.length * ROW } as CSSProperties}>
          {view.rows.map((name, i) => (
            <div key={name + i} className={`ls-row${i === view.mine ? ' mine' : ''}`} style={{ top: i * ROW }}>
              <span className="ls-dot" />
              <span className="ls-name">
                <b>{name}{view.express?.includes(i) && <span className="ls-ex" aria-label="급행 정차">급</span>}</b>
                {i === view.mine && arrivals.map(({ t, s }) => (
                  <span key={t.no + t.dest} className="ls-arr">
                    <em>{s.sec === null ? t.status : s.sec < 60 ? '곧' : `${s.estimated ? '약 ' : ''}${Math.round(s.sec / 60)}분`}</em> {t.dest}행{t.kind && t.kind !== '일반' && ` ${t.kind}`}
                  </span>
                ))}
                {view.branches.filter(b => b.at === i).map(b => <span key={b.from} className="ls-branch">{b.from} 방면에서 합류</span>)}
              </span>
            </div>
          ))}
          {view.trains.map(t => {
            const p = place(t);
            if (p < -0.5 || p > view.rows.length - 0.5) return null;
            return (
              <div key={t.no} className="ls-train" style={{ transform: `translateY(${p * ROW + ROW / 2}px)` }}
                aria-label={`${t.dest}행 ${t.no} 열차`}>
                <span className="ls-badge">{t.dest}{t.express && ' 급행'}{t.itx && ' ITX'}{t.last && ' 막차'}<small>{t.no}</small></span>
                <i aria-hidden>🚇</i>
              </div>
            );
          })}
        </div>
      )}
      {view && !view.trains.length && <p className="muted">지금 이 구간에 운행 중인 열차 정보가 없어요.</p>}
      {view && (
        <button className="refresh" onClick={() => setTick(x => x + 1)}>
          {new Date(view.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} 기준 · ↻ 새로고침
        </button>
      )}
      {view?.express && <p className="muted ls-note"><span className="ls-ex" aria-hidden>급</span> 급행이 서는 역이에요.{view.special && ' 특급은 일부 역을 지나쳐요.'}</p>}
      <p className="muted ls-note">역 사이 위치는 시간표 기준 추정이에요. 다음 역 정보가 오기 전에는 역 앞에서 기다려요.</p>
    </Sheet>
  );
}
