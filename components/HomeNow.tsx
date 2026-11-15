'use client';
// Home's "지금" card: the one thing worth knowing right now (lib/home-now.ts picks which). The only ink card in the app.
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

export function NowBus({ stop, pick, fetchedAt }: { stop: Favorite; pick: MyBusPick; fetchedAt: Date }) {
  const a = pick.arrival;
  const walkMin = stop.walkMin ?? pick.alert?.lead_min ?? null;
  const { band, v, band2, v2 } = useDeparture(a, walkMin, fetchedAt);
  const reason = pick.reason === 'alert' ? `지금 · ${Number(pick.alert!.start_time.slice(0, 2))}시 알림` : pick.reason === 'pinned' ? '지금 · 고정한 버스' : '지금 · 가장 빨리 와요';
  const loc = a.locationNo1;
  // This bus is out of reach → the foot says what the next one means instead of "놓치면 다음 N분".
  const next = v2 ? (v2.kind === 'missed' ? `다음 버스 ${minText(band2!.eta)}도 어려워요` : `다음 버스 ${minText(band2!.eta)} · ${VERDICT[v2.kind](v2)}`) : null;
  const foot = [
    next ?? (band2 ? `놓치면 다음 ${minText(band2.eta)}` : null),
    a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 ? `${a.remainSeatCnt1}석` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Link className="now" href="/buses" aria-label={`지금: ${a.routeName}번 ${band ? minText(band.eta) : ''}, 버스 화면 열기`}>
      <Kicker tone="accent" label={reason} place={favLabel(stop)} />
      <div className="now-main">
        <div className="now-what">
          <b className="now-route">{a.routeName}</b>
          <span className="now-sub">{a.routeDestName} 방면</span>
        </div>
        <div className="now-eta">
          <div className="now-num">
            {band ? (band.eta < 60 ? <b className="now-soon">곧 도착</b> : <><b>{Math.round(band.eta / 60)}</b><span>분</span></>) : <span className="now-sub">정보 없음</span>}
          </div>
          {band && <span className="now-sub">{rangeText(band)}{band.estimated ? ' · 추정' : ''}</span>}
        </div>
      </div>
      {loc !== null && (
        <div className="now-trackrow">
          <div className="now-track" aria-hidden>
            <span className="now-bus" />
            {loc > TRACK_MAX && <span className="now-more">···</span>}
            {Array.from({ length: Math.max(0, Math.min(loc, TRACK_MAX) - 1) }, (_, i) => <span key={i} className="now-stop" />)}
            <span className="now-stop mine" />
          </div>
          <span className="now-left">{loc}정거장 전</span>
        </div>
      )}
      <div className={`now-verdict ${v?.kind ?? 'unset'}`}>
        <span className="now-dot" aria-hidden />
        {walkMin && v
          ? <span>걸어서 {walkMin}분 · <b>{VERDICT[v.kind](v)}</b></span>
          : <span>걸음 시간을 정하면 언제 나갈지 알려 드려요 ›</span>}
      </div>
      {foot && <div className="now-foot">{foot}</div>}
    </Link>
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
