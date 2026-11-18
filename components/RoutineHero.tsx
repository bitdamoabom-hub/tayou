'use client';
// 알림 탭 header (launch switch on): the home sky with what to do now for my commute. In a leg's window: when to leave for its
// bus or train (live, every 30 s while visible) and today's three steps; otherwise the next leg. Design: docs/design/alerts-routine.html (A)
import { useEffect, useMemo, useState } from 'react';
import { sceneAt, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import { activeLeg, leaveLine, nextLeg, type SetLeg } from '@/lib/routine-set.ts';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { isHoliday } from '@/lib/holidays.ts';
import { pollVisible } from '@/lib/poll.ts';
import { LINES, secondsLeft, type SubwayLine } from '@/lib/subway.ts';
import { DAYS } from '@/lib/alerts-client.ts';

const POLL_MS = 30_000; // same as the bus screen
export const legEmoji = (l: SetLeg) => (l.leg === 'go' ? '🌅' : '🌙');
export const legPlace = (l: SetLeg) => (l.kind === 'bus' ? `${l.stationName ?? ''} ${l.routeName ?? ''}`
  : `${l.target} ${l.lineId ? LINES[l.lineId]?.name ?? '' : ''} ${l.heading ? `${l.heading} 방면` : ''}`).trim();
const clock = (ms: number) => { const k = new Date(ms + 9 * 3600_000); return k.toISOString().slice(11, 16); };

/** Seconds until the leg's next buses or trains, as fetched (at = when). */
function useLegSecs(leg: SetLeg | null) {
  const [secs, setSecs] = useState<{ at: number; list: number[] } | null>(null);
  useEffect(() => {
    setSecs(null);
    if (!leg) return;
    let alive = true;
    const stop = pollVisible(async () => {
      try {
        let list: number[];
        if (leg.kind === 'bus') {
          const d = await fetch(`/api/stations/${leg.region}/${leg.stationId}/arrivals`).then(r => r.json());
          const a = (d.arrivals as Arrival[] | undefined)?.find(x => String(x.routeId) === leg.routeId);
          list = a ? [a.predictTimeSec1, a.predictTimeSec2].filter((n): n is number => n !== null) : [];
        } else {
          const d = await fetch(`/api/subway/arrivals?name=${encodeURIComponent(leg.target)}`).then(r => r.json());
          const now = Date.now();
          const dir = (d.lines as SubwayLine[] | undefined)?.find(l => l.id === leg.lineId)?.directions.find(x => x.updn === leg.updn);
          list = (dir?.trains ?? []).map(t => secondsLeft(t, now)).flatMap(s => (s.sec === null || s.stale ? [] : [s.sec])).sort((a, b) => a - b);
        }
        if (alive) setSecs({ at: Date.now(), list });
      } catch { /* keep the last answer */ }
      return POLL_MS;
    });
    return () => { alive = false; stop(); };
  }, [leg?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- one poll per leg
  return secs;
}

export default function RoutineHero({ legs, paid }: { legs: SetLeg[]; paid: boolean }) {
  const [now, setNow] = useState<number | null>(null); // after mount: server and phone clocks differ
  useEffect(() => { const f = () => setNow(Date.now()); f(); const t = setInterval(f, 15_000); return () => clearInterval(t); }, []);
  const scene: Scene | null = now === null ? null : sceneAt(new Date(now));
  const svg = useMemo(() => (scene ? skySvg(scene, 'clear') : ''), [scene]);
  const k = now === null ? null : kstNow(new Date(now));
  const act = k ? activeLeg(legs, k, isHoliday(k.date)) : null;
  const secs = useLegSecs(act);
  const next = !act && now !== null ? nextLeg(legs, new Date(now), isHoliday) : null;

  let body;
  if (act && now !== null) {
    const gone = secs ? (now - secs.at) / 1000 : 0;
    const line = secs ? leaveLine(secs.list.map(s => s - gone).filter(s => s > 0), (act.walkMin ?? 0) * 60) : null;
    body = (
      <>
        <div className="rh-k">{legEmoji(act)} {act.label} 루틴 · {legPlace(act)}</div>
        <div className="rh-big">{line ? line.big : '불러오는 중…'}</div>
        <div className="rh-sub">{line?.sub ?? `걸어서 ${act.walkMin}분`}</div>
        <ol className="rh-tl">
          <li className="done"><b>{act.startTime}</b><i />루틴 시작</li>
          {line?.leaveIn != null && <li className="rh-now"><b>{clock(now + line.leaveIn * 1000)}</b><i />나갈 때 알림</li>}
          {line?.arriveIn != null && <li><b>{clock(now + line.arriveIn * 1000)}</b><i />{act.kind === 'bus' ? `${act.routeName}번` : '열차'} 도착</li>}
        </ol>
      </>
    );
  } else if (next) {
    const [, m, d] = next.date.split('-').map(Number);
    const wd = DAYS[(new Date(`${next.date}T00:00:00Z`).getUTCDay() + 6) % 7];
    body = (
      <>
        <div className="rh-k">다음 루틴</div>
        <div className="rh-big">{next.days === 0 ? '오늘' : next.days === 1 ? '내일' : `${m}/${d}(${wd})`} {next.leg.startTime}</div>
        <div className="rh-sub">{legEmoji(next.leg)} {next.leg.label} · {legPlace(next.leg)} · 그때 나갈 때를 알려 드려요</div>
      </>
    );
  } else {
    body = (
      <>
        <div className="rh-k">알림</div>
        <div className="rh-big">출근길을<br />알아서 챙겨 드려요</div>
        <div className="rh-sub">{paid ? '출근·퇴근을 정해 두면 나갈 때 알려 드려요' : '구독하면 출퇴근 루틴을 쓸 수 있어요'}</div>
      </>
    );
  }
  return (
    <header className={`hh sub-sky rh${scene ? ` sky-${scene}` : ''}`}>
      {/* our own drawing (lib/sky-svg.ts): numbers only, no outside text */}
      {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="rh-body" aria-live="polite">{body}</div>
    </header>
  );
}
