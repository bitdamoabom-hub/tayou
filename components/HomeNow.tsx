'use client';
// Home's "지금" card: a 지연·무정차 notice or tonight's last train (lib/home-now.ts picks which; my bus is in HomeHero).
import Link from 'next/link';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import type { MyBusPick } from '@/lib/my-bus.ts';
import { rangeText } from '@/lib/eta.ts';
import { leaveBy } from '@/lib/home-now.ts';
import { clockText } from '@/lib/subway-tt.ts';
import { LINES, stationTitle } from '@/lib/subway.ts';
import { minText, useDeparture, VERDICT } from './MyBusHero.tsx';

const TRACK_MAX = 7; // dots between the bus and my stop; farther buses show "…"

export type NoticeNow = { title: string; lines: string[]; here: boolean; startsAt: number };
export type LastNow = { name: string; lineId: string; heading: string; time: string; minutes: number; walkMin: number | null };

const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}시간 ${Math.round(min % 60)}분` : `${Math.round(min)}분`);

function Kicker({ tone, label, place }: { tone: 'accent' | 'warn' | 'danger'; label: string; place: string }) {
  return (
    <div className="now-kicker">
      <span className={`now-dot ${tone}`} aria-hidden />
      <span>{label}</span>
      <span className="now-place">{place}</span>
    </div>
  );
}

export function NowNotice({ station, notice }: { station: string; notice: NoticeNow }) {
  const ago = Math.max(0, Math.round((Date.now() - notice.startsAt) / 60_000));
  const lines = notice.lines.map(l => LINES[l]?.name ?? l).join(' · ');
  return (
    <Link className="now alarm" href="/subway" aria-label={`운행 알림: ${notice.title}, 지하철 화면 열기`}>
      <Kicker tone="danger" label="운행 알림" place={stationTitle(station)} />
      <div className="now-title">{notice.title}</div>
      <div className="now-verdict danger">
        <span className="now-dot" aria-hidden />
        <span>{notice.here ? <b>이 역은 지금 서지 않아요</b> : <b>{lines}</b>}{ago < 600 && ` · ${ago < 1 ? '방금' : `${ago}분 전`}`}</span>
      </div>
      <div className="now-foot">역 화면에서 자세히 보기 ›</div>
    </Link>
  );
}

export function NowLast({ last }: { last: LastNow }) {
  const line = LINES[last.lineId];
  return (
    <Link className="now night" href="/subway" aria-label={`막차 ${clockText(last.time)}, 지하철 화면 열기`}>
      <Kicker tone="warn" label="오늘 막차" place={stationTitle(last.name)} />
      <div className="now-main">
        <div className="now-what">
          <b className="now-route">{line?.name ?? '지하철'}</b>
          <span className="now-sub">{last.heading} 방면</span>
        </div>
        <div className="now-eta">
          <div className="now-num"><b className="now-clock">{clockText(last.time)}</b></div>
          <span className="now-sub">{hm(last.minutes)} 남음</span>
        </div>
      </div>
      <div className="now-verdict warn">
        <span className="now-dot" aria-hidden />
        {last.walkMin
          ? <span>걸어서 {last.walkMin}분 · <b>{leaveBy(last.time, last.walkMin)}까지 나가세요</b></span>
          : <span>역까지 걸음 시간을 정하면 나갈 시각을 알려 드려요</span>}
      </div>
    </Link>
  );
}
