'use client';
// Home: every favorite as a swipeable card — bus stops, then subway stations, in saved order. Only the card in view
// polls (30 s), so the daily API quotas don't grow with the number of favorites.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import { subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { LINES, secondsLeft, stationTitle, type SubwayLine } from '@/lib/subway.ts';
import { pollVisible } from '@/lib/poll.ts';
import { KEEP_STALE_MS } from '@/lib/stale.ts';

const REFRESH_MS = 30_000;
const ROWS = 3;
const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);

/** Polls url while `live` and the page is visible; keeps the last value when the card scrolls away. */
function usePoll<T>(url: string, live: boolean, pick: (d: any) => T): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  const okAt = useRef(0);
  useEffect(() => {
    if (!live) return;
    return pollVisible(async () => {
      const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (d) okAt.current = Date.now();
      setV(p => (d ? pick(d) : p != null && Date.now() - okAt.current < KEEP_STALE_MS ? p : null)); // a failed refresh keeps the last rows a while
      return REFRESH_MS;
    });
  }, [url, live]); // eslint-disable-line react-hooks/exhaustive-deps -- pick is a pure mapper
  return v;
}

type Row = { key: string; no: string; color?: string; sub: string; t: string };

function Rows({ rows, empty }: { rows: Row[] | null | undefined; empty: string }) {
  if (rows === undefined) return <div className="skeleton fav-skel" />;
  if (rows === null) return <p className="fav-empty">도착 정보를 불러오지 못했어요</p>;
  if (!rows.length) return <p className="fav-empty">{empty}</p>;
  return (
    <ul className="fav-rows">
      {rows.map(r => (
        <li key={r.key}>
          <span className="no">{r.color && <i className="line-dot" style={{ background: r.color }} />}{r.no}</span>
          <span className="s">{r.sub}</span>
          <span className="t">{r.t}</span>
        </li>
      ))}
    </ul>
  );
}

function BusCard({ f, live }: { f: Favorite; live: boolean }) {
  const rows = usePoll(`/api/stations/${f.region}/${f.id}/arrivals`, live, d => (d.arrivals as Arrival[])
    .filter(a => a.predictTimeSec1 !== null)
    .sort((a, b) => a.predictTimeSec1! - b.predictTimeSec1!)
    .slice(0, ROWS)
    .map(a => ({ key: `${a.routeId}`, no: a.routeName, sub: a.locationNo1 !== null ? `${a.locationNo1}정거장 전` : '', t: mins(a.predictTimeSec1!) })));
  return (
    <Link className="fav-card" href={`/buses?stop=${f.region}:${f.id}`}>
      <div className="fav-head">
        <span className="fav-kind" aria-hidden>🚌</span>
        <span className="fav-name"><b>{favLabel(f)}</b>{f.alias && <span>{f.name}</span>}</span>
      </div>
      <Rows rows={rows} empty="지금 오는 버스가 없어요" />
    </Link>
  );
}

function SubwayCard({ s, live }: { s: SubwayFav; live: boolean }) {
  const rows = usePoll(`/api/subway/arrivals?name=${encodeURIComponent(s.name)}`, live, d => {
    const now = Date.now(), out: (Row & { sec: number })[] = [];
    for (const l of (d.lines ?? []) as SubwayLine[]) for (const dir of l.directions) {
      const next = dir.trains.map(t => secondsLeft(t, now)).filter(x => x.sec !== null && !x.stale).sort((a, b) => a.sec! - b.sec!)[0];
      if (next) out.push({ key: `${l.id}${dir.updn}`, no: l.name, color: l.color, sub: `${dir.heading} 방면`, t: mins(next.sec!), sec: next.sec! });
    }
    return out.sort((a, b) => a.sec - b.sec).slice(0, ROWS);
  });
  return (
    <Link className="fav-card" href={`/subway?station=${encodeURIComponent(s.name)}`}>
      <div className="fav-head">
        <span className="fav-kind" aria-hidden>🚇</span>
        <span className="fav-name">
          <b>{subwayFavLabel(s)}</b>
          <span>{s.lines.map(id => <i key={id} className="line-dot" style={{ background: LINES[id]?.color }} title={LINES[id]?.name} />)}{s.alias ? stationTitle(s.name) : ''}</span>
        </span>
      </div>
      <Rows rows={rows} empty={s.realtime ? '지금 오는 열차가 없어요' : '이 역은 실시간 정보가 없어요'} />
    </Link>
  );
}

export default function FavRow({ bus, subway }: { bus: Favorite[]; subway: SubwayFav[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const total = bus.length + subway.length;
  const onScroll = () => {
    const el = ref.current, first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    setActive(Math.min(total - 1, Math.round(el.scrollLeft / (first.offsetWidth + 10))));
  };
  if (!total) return null;
  return (
    <section aria-label="즐겨찾기">
      <div className={`favrow${total === 1 ? ' one' : ''}`} ref={ref} onScroll={onScroll}>
        {bus.map((f, i) => <BusCard key={`b${f.region}:${f.id}`} f={f} live={i === active} />)}
        {subway.map((s, i) => <SubwayCard key={`s${s.name}`} s={s} live={bus.length + i === active} />)}
      </div>
      {total > 1 && (
        <div className="fav-dots" aria-hidden>
          {Array.from({ length: total }, (_, i) => <i key={i} className={i === active ? 'on' : undefined} />)}
        </div>
      )}
    </section>
  );
}
