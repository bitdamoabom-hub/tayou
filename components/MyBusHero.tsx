'use client';
// Home's top card: where "내 버스" is now (mini route strip), when it comes (with the error range) and whether to leave now.
// Times come from the stop's arrival info (polled by MyBuses); the strip from the bus-position API, which may stop (quota).
import { useEffect, useRef, useState } from 'react';
import { favLabel, type Favorite } from '@/lib/favorites.ts';
import type { MyBusPick } from '@/lib/my-bus.ts';
import type { Arrival } from '@/lib/alert-logic.ts';
import { heroBus, stripRows, stripShape } from '@/lib/my-bus.ts';
import { etaBand, keepGo, rangeText, verdict, type Verdict } from '@/lib/eta.ts';
import { approaching, findMySeq, type BusPos, type RouteStop } from '@/lib/bus-position.ts';
import { buzz } from '@/lib/haptics.ts';
import { crowdAdvice } from '@/lib/crowd-advice.ts';
import { walkWithWeather } from '@/lib/weather.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { shareTrip } from '@/lib/share-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import Sheet from './Sheet.tsx';
import { pollVisible } from '@/lib/poll.ts';
import { getJson, once } from './BusView.tsx';

const POLL_MS = 15_000;
const DOTS_MAX = 7; // dots = the stops between the bus and mine; farther buses get "···" first
const STRIP_MAX_STOPS = 15; // farther than this: no position polling (daily quota), dots only
const CROWD = ['', '여유', '보통', '혼잡', '매우혼잡'];
const POS_FRESH_MS = 30_000;
// Last strip data per route, so reopening the screen draws the strip at once (positions only while fresh; the poll refreshes them).
const stopsMemo = new Map<string, RouteStop[]>();
const posMemo = new Map<string, { at: number; data: BusPos[] }>();
const freshPos = (base: string) => { const p = posMemo.get(base); return p && Date.now() - p.at < POS_FRESH_MS ? p.data : null; };

export const minText = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);
export const VERDICT: Record<Verdict['kind'], (v: Verdict) => string> = {
  relaxed: v => `여유 있어요 · ${Math.floor(v.leaveIn / 60)}분 뒤 나가세요`,
  go: () => '지금 나가세요',
  hurry: () => '빠듯해요 · 서두르면 탈 수 있어요',
  'if-late': () => '빠듯해요 · 늦게 오면 탈 수 있어요',
  missed: () => '이번 건 어려워요',
};

/** Live band + departure verdict for the arrival's first bus (and the next one when this one's missed), ticking every second.
 *  The verdict is held at "지금 나가세요" per bus (lib/eta.ts keepGo). Shared by this hero and the home "지금" card. */
export function useDeparture(a: Arrival, walkMin: number | null, fetchedAt: Date) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const elapsed = Math.max(0, (now - fetchedAt.getTime()) / 1000);
  const band = etaBand(a.predictTimeSec1, a.locationNo1, elapsed);
  const key = `${a.routeId}:${a.plateNo1 ?? ''}`;
  const go = useRef<{ key: string; leaveIn: number } | null>(null);
  if (go.current && go.current.key !== key) go.current = null;
  const v = band && walkMin ? keepGo(go.current?.leaveIn ?? null, verdict(band, walkMin * 60, a.locationNo1)) : null;
  if (v?.kind === 'go' && !go.current) go.current = { key, leaveIn: v.leaveIn };
  if (v && v.kind !== 'go' && v.kind !== 'relaxed') go.current = null;
  const band2 = etaBand(a.predictTimeSec2, a.locationNo2, elapsed);
  const v2 = v?.kind === 'missed' && band2 && walkMin ? verdict(band2, walkMin * 60, a.locationNo2) : null;
  return { band, v, band2, v2, key };
}

type Props = { stop: Favorite; pick: MyBusPick; fetchedAt: Date; onOpen: () => void; onAlert?: () => void; onWalk: () => void; paid?: boolean };

export default function MyBusHero({ stop, pick, fetchedAt, onOpen, onAlert, onWalk, paid }: Props) {
  const a = pick.arrival;

  // Strip data: stops once per route, positions every 15s while visible; any failure (429 quota, 502) → dots only.
  const base = `/api/routes/${a.routeId}`;
  const [stops, setStops] = useState<RouteStop[] | null>(() => stopsMemo.get(base) ?? null);
  const [buses, setBuses] = useState<BusPos[] | null>(() => freshPos(base));
  const [posFailed, setPosFailed] = useState(false);
  const near = a.locationNo1 !== null && a.locationNo1 <= STRIP_MAX_STOPS;
  useEffect(() => { setStops(stopsMemo.get(base) ?? null); setBuses(freshPos(base)); setPosFailed(false); }, [base]);
  useEffect(() => {
    if (!near || posFailed) return;
    let alive = true;
    once<RouteStop[]>(`${base}/stops`).then(s => { stopsMemo.set(base, s); if (alive) setStops(s); }, () => alive && setPosFailed(true));
    const stop = pollVisible(async () => {
      try { const d = await getJson<BusPos[]>(`${base}/positions`); posMemo.set(base, { at: Date.now(), data: d.data }); if (alive) setBuses(d.data); return POLL_MS; }
      catch { if (alive) setPosFailed(true); return null; }
    });
    return () => { alive = false; stop(); };
  }, [base, near, posFailed]);

  const mySeq = stops?.length ? findMySeq(stops, stop.id, a.staOrder) : null;
  const coming = buses && mySeq !== null ? approaching(buses, mySeq) : [];
  const bus = heroBus(coming, a.plateNo1, a.locationNo1);
  const rows = bus && stops && mySeq !== null && !posFailed ? stripRows(stops, bus.seq, mySeq) : null;
  // Strip still loading: hold its space (same rows, same height) instead of flashing the dots first.
  const loading = !rows && near && !posFailed && (stops === null || buses === null);

  const baseWalk = stop.walkMin ?? pick.alert?.lead_min ?? null;
  const weather = useWeather(paid ? stop : null); // 걸음 보정 is paid (free after launch shows the weather on home only)
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, weather);
  const { band, v, band2, v2, key } = useDeparture(a, walkMin, fetchedAt);

  // One buzz + flash when it's a stop away, once per bus (the screen must be open: no background work on the web).
  const [flash, setFlash] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);
  const buzzed = useRef(new Set<string>());
  useEffect(() => {
    if (a.locationNo1 === null || a.locationNo1 > 1 || buzzed.current.has(key)) return;
    buzzed.current.add(key);
    buzz(200); setFlash(true);
  }, [a.locationNo1, key]);
  // Its own effect: a refetch or a new bus mid-flash must not cancel the timer and leave the class stuck on.
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(false), 1300); return () => clearTimeout(t); }, [flash]);

  // "다음 차가 나아요" (paid at launch): crowding from positions (the bus after mine in the list), seats from the arrival.
  const second = bus ? coming[coming.indexOf(bus) + 1] : undefined;
  const advice = paid && band ? crowdAdvice({ eta: band.eta, crowd: bus?.crowd ?? null, seats: a.remainSeatCnt1 },
    band2 ? { eta: band2.eta, crowd: second?.crowd ?? null, seats: a.remainSeatCnt2 } : null, walkMin ? walkMin * 60 : null) : null;

  const reason = pick.reason === 'alert' ? `${Number(pick.alert!.start_time.slice(0, 2))}시 알림` : pick.reason === 'pinned' ? '★ 고정' : '가장 빨리 와요';
  const chips = [
    a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 ? `${a.remainSeatCnt1}석` : null,
    bus?.crowd ? CROWD[bus.crowd] : null,
    bus?.low ? '저상' : null,
    band2 ? `놓치면 다음 ${minText(band2.eta)}` : null,
  ].filter(Boolean) as string[];

  return (
    <section className={`hero${flash ? ' flash-once' : ''}`} aria-label={`내 버스 ${a.routeName}번 위치 크게 보기`} role="button" tabIndex={0}
      onClick={e => { if (!(e.target as Element).closest('button, a')) onOpen(); }}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}>
      <div className="hero-top">
        <div><span className="no">{a.routeName}</span><span className="dir">{a.routeDestName} 방면</span></div>
        <div className="hero-eta">{band ? minText(band.eta) : '정보 없음'}</div>
      </div>
      <div className="hero-sub">
        <span className="pill">{reason}</span>
        {band && <span>{rangeText(band)}{band.estimated ? ' · 추정' : ''}</span>}
      </div>

      {rows ? (
        <ol className="hero-strip">
          {rows.map((r, i) => r.kind === 'gap'
            ? <li key={`gap${i}`} className="gap">… {r.count}개 정류장</li>
            : (
              <li key={r.stop.seq} className={r.mine ? 'mine' : undefined}>
                <span className="dot" aria-hidden />
                <span className="nm">{r.mine ? <b>{favLabel(stop)}</b> : r.stop.name}</span>
                {r.stop.seq === bus!.seq && <span className="pill on">🚌 {bus!.at ? '정차 중' : '지나는 중'}</span>}
                {r.mine && a.locationNo1 !== null && <span className="left">{a.locationNo1}정거장 전</span>}
              </li>
            ))}
        </ol>
      ) : loading ? (
        <ol className="hero-strip" aria-label={`${a.locationNo1}정거장 전`}>
          {stripShape(a.locationNo1!).map((k, i, all) => k === 'gap'
            ? <li key={i} className="gap" aria-hidden><span className="skeleton strip-skel" /></li>
            : (
              <li key={i} className={i === all.length - 1 ? 'mine' : undefined} aria-hidden={i < all.length - 1 || undefined}>
                <span className="dot" aria-hidden /><span className="skeleton strip-skel" />
                {i === all.length - 1 && <span className="left">{a.locationNo1}정거장 전</span>}
              </li>
            ))}
        </ol>
      ) : a.locationNo1 !== null && (
        <div className="hero-dots" aria-label={`${a.locationNo1}정거장 전`}>
          <span aria-hidden>🚌</span>
          {a.locationNo1 > DOTS_MAX && <span className="more" aria-hidden>···</span>}
          {Array.from({ length: Math.max(0, Math.min(a.locationNo1, DOTS_MAX) - 1) }, (_, i) => <span key={i} className="dot" aria-hidden />)}
          <span className="dot mine" aria-hidden />
          <span className="left">{a.locationNo1}정거장 전</span>
        </div>
      )}

      {walkMin && v ? (
        <button className={`hero-verdict ${v.kind}`} onClick={onWalk} aria-label={`걸음 시간 ${walkMin}분, 바꾸기`}>
          🚶 {wx ? <>{wx} · 걸어서 {baseWalk}→{walkMin}분</> : <>걸어서 {walkMin}분</>} · <b>{VERDICT[v.kind](v)}</b>
          {v2 && <span className="next"> · 다음 버스 {minText(band2!.eta)} ({VERDICT[v2.kind](v2)})</span>}
        </button>
      ) : (
        <button className="hero-verdict unset" onClick={onWalk}>🚶 걸음 시간을 정하면 언제 나갈지 알려 드려요</button>
      )}

      {advice && <div className="hero-advice">{advice.kind === 'crowd' ? '👥' : '💺'} {advice.text}</div>}
      {!!chips.length && <div className="hero-chips">{chips.map(c => <span key={c} className="pill">{c}</span>)}</div>}
      <div className="hero-actions">
        <button className="btn ghost" onClick={onOpen}>위치 크게 ›</button>
        {onAlert && <button className="btn ghost" onClick={onAlert}>🔔 알림</button>}
        {a.plateNo1 && stops && mySeq !== null && <button className="btn ghost" onClick={() => setSharing(true)}>📤 공유</button>}
      </div>
      {sharing && stops && mySeq !== null && (
        <Sheet label="내 이동 공유" onClose={() => setSharing(false)}>
          <h2>어디서 내리세요?</h2>
          <p className="muted">{a.routeName}번이 그 정류장에 가까워지는 걸 링크로 실시간 보여 줘요. 내 이름·위치는 담기지 않고, 도착하거나 3시간이 지나면 끝나요.</p>
          {shareErr && <p className="error">{shareErr}</p>}
          <ul className="share-stops">
            {stops.filter(s => s.seq > mySeq).map(s => (
              <li key={s.seq}><button className="link-btn" onClick={async () => {
                const err = await shareTrip({ kind: 'bus', routeId: String(a.routeId), routeName: a.routeName, plate: a.plateNo1, destSeq: s.seq }, `${a.routeName}번 타고 ${s.name}(으)로 가는 중`);
                if (err === 'login') { setSharing(false); return requestLogin('내 버스를 링크로 공유할 수 있어요'); }
                setShareErr(err); if (!err) setSharing(false);
              }}>{s.name}</button></li>
            ))}
          </ul>
        </Sheet>
      )}
    </section>
  );
}
