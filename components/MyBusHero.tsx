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
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { getJson, once } from './BusView.tsx';
import { Bell, Bus, Megaphone } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useAccessible } from './useAccessible.ts';
import type { Key, Tr } from '@/lib/i18n/index.ts';
import Tick from './Tick.tsx';

const STEPS_MAX = 7; // from here each stop left is one step on the line; farther buses wait at its left end
const STRIP_MAX_STOPS = 15; // farther than this: no position polling (daily quota), line only
const CROWD: Key[] = ['home.crowd1', 'home.crowd2', 'home.crowd3', 'home.crowd4']; // crowd 1~4
const POS_FRESH_MS = 30_000;
// Last strip data per route, so reopening the screen draws the strip at once (positions only while fresh; the poll refreshes them).
const stopsMemo = new Map<string, RouteStop[]>();
const posMemo = new Map<string, { at: number; data: BusPos[] }>();
const freshPos = (base: string) => { const p = posMemo.get(base); return p && Date.now() - p.at < POS_FRESH_MS ? p.data : null; };

export const minText = (sec: number, t: Tr) => (sec < 60 ? t('home.soon') : t('home.min', { n: Math.round(sec / 60) }));
export const VERDICT: Record<Verdict['kind'], (v: Verdict, t: Tr) => string> = {
  relaxed: (v, t) => t('home.verdict.relaxed', { n: Math.floor(v.leaveIn / 60) }),
  go: (_, t) => t('home.verdict.go'),
  hurry: (_, t) => t('home.verdict.hurry'),
  'if-late': (_, t) => t('home.verdict.ifLate'),
  missed: (_, t) => t('home.verdict.missed'),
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

type Props = { stop: Favorite; pick: MyBusPick; fetchedAt: Date; onOpen: () => void; onAlert?: () => void; onRide?: () => void; onWalk: () => void; paid?: boolean;
  reports?: { text: string; tone: string }[]; onReport?: () => void };

export default function MyBusHero({ stop, pick, fetchedAt, onOpen, onAlert, onRide, onWalk, paid, reports = [], onReport }: Props) {
  const t = useT();
  useStopNames();
  const [accessible] = useAccessible();
  const a = pick.arrival;

  // Strip data: stops once per route, positions every 30 s while visible (60 s while the bus is 5+ min away); any failure (429 quota, 502) → line only.
  const base = `/api/routes/${a.routeId}`;
  const [stops, setStops] = useState<RouteStop[] | null>(() => stopsMemo.get(base) ?? null);
  const [buses, setBuses] = useState<BusPos[] | null>(() => freshPos(base));
  const [posFailed, setPosFailed] = useState(false);
  const near = a.locationNo1 !== null && a.locationNo1 <= STRIP_MAX_STOPS;
  const pollMs = useRef(0);
  pollMs.current = arrivalPollMs([a]);
  useEffect(() => { setStops(stopsMemo.get(base) ?? null); setBuses(freshPos(base)); setPosFailed(false); }, [base]);
  useEffect(() => {
    if (!near || posFailed) return;
    let alive = true;
    once<RouteStop[]>(`${base}/stops`).then(s => { stopsMemo.set(base, s); if (alive) setStops(s); }, () => alive && setPosFailed(true));
    const stop = pollVisible(async () => {
      try { const d = await getJson<BusPos[]>(`${base}/positions`); posMemo.set(base, { at: Date.now(), data: d.data }); if (alive) setBuses(d.data); return pollMs.current; }
      catch { if (alive) setPosFailed(true); return null; }
    });
    return () => { alive = false; stop(); };
  }, [base, near, posFailed]);

  const mySeq = stops?.length ? findMySeq(stops, stop.id, a.staOrder) : null;
  const coming = buses && mySeq !== null ? approaching(buses, mySeq) : [];
  const bus = heroBus(coming, a.plateNo1, a.locationNo1);
  const rows = bus && stops && mySeq !== null && !posFailed ? stripRows(stops, bus.seq, mySeq) : null;
  // Strip still loading: hold its space (same rows, same height) instead of flashing the line first.
  const loading = !rows && near && !posFailed && (stops === null || buses === null);

  const baseWalk = stop.walkMin ?? pick.alert?.lead_min ?? null;
  const weather = useWeather(paid ? stop : null); // 걸음 보정 is paid (free after launch shows the weather on home only)
  const { min: walkMin, reason: wx } = walkWithWeather(baseWalk, weather, t);
  const { band, v, band2, v2, key } = useDeparture(a, walkMin, fetchedAt);

  // One buzz + flash when it's a stop away, once per bus (the screen must be open: no background work on the web).
  const [flash, setFlash] = useState(false);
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
    band2 ? { eta: band2.eta, crowd: second?.crowd ?? null, seats: a.remainSeatCnt2 } : null, walkMin ? walkMin * 60 : null, t) : null;

  const steps = Math.min(a.locationNo1 ?? 0, STEPS_MAX);
  const reason = pick.reason === 'alert' ? t('home.bus.alertAt', { h: Number(pick.alert!.start_time.slice(0, 2)) })
    : t(pick.reason === 'pinned' ? 'home.bus.pinned' : pick.reason === 'picked' ? 'home.bus.picked' : 'home.bus.soonest');
  const lowText = t('home.bus.lowFloor');
  const chips = [
    a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 ? t('home.seats', { n: a.remainSeatCnt1 }) : null,
    bus?.crowd && CROWD[bus.crowd - 1] ? t(CROWD[bus.crowd - 1]) : null,
    bus?.low ? lowText : null,
    band2 ? t('home.bus.ifMissed', { t: minText(band2.eta, t) }) : null,
  ].filter(Boolean) as string[];

  return (
    <section className={`hero${flash ? ' flash-once' : ''}`} aria-label={t('home.bus.label', { route: a.routeName })} role="button" tabIndex={0}
      onClick={e => { if (!(e.target as Element).closest('button, a')) onOpen(); }}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}>
      <div className="hero-top">
        <div><span className="no">{a.routeName}</span><span className="dir">{t('home.toward', { dest: stopLabel(a.routeDestName) })}</span></div>
        <div className="hero-eta">{band ? <Tick>{minText(band.eta, t)}</Tick> : t('home.noInfo')}</div>
      </div>
      <div className="hero-sub">
        <span className="pill">{reason}</span>
        {band && <span>{rangeText(band, t)}{band.estimated ? ` · ${t('home.bus.estimated')}` : ''}</span>}
      </div>

      {rows ? (
        <ol className="hero-strip">
          {rows.map((r, i) => r.kind === 'gap'
            ? <li key={`gap${i}`} className="gap">… {t('home.bus.gap', { n: r.count })}</li>
            : (
              <li key={r.stop.seq} className={r.mine ? 'mine' : undefined}>
                <span className="dot" aria-hidden />
                <span className="nm">{r.mine ? <b>{favLabel(stop)}</b> : stopLabel(r.stop.name)}</span>
                {r.stop.seq === bus!.seq && <span className="pill on">🚌 {t(bus!.at ? 'home.bus.stopped' : 'home.bus.passing')}</span>}
                {r.mine && a.locationNo1 !== null && <span className="left">{t('home.stopsAway', { n: a.locationNo1 })}</span>}
              </li>
            ))}
        </ol>
      ) : loading ? (
        <ol className="hero-strip" aria-label={t('home.stopsAway', { n: a.locationNo1! })}>
          {stripShape(a.locationNo1!).map((k, i, all) => k === 'gap'
            ? <li key={i} className="gap" aria-hidden><span className="skeleton strip-skel" /></li>
            : (
              <li key={i} className={i === all.length - 1 ? 'mine' : undefined} aria-hidden={i < all.length - 1 || undefined}>
                <span className="dot" aria-hidden /><span className="skeleton strip-skel" />
                {i === all.length - 1 && <span className="left">{t('home.stopsAway', { n: a.locationNo1! })}</span>}
              </li>
            ))}
        </ol>
      ) : a.locationNo1 !== null && (
        <div className="hero-line">
          <div className="track">
            <i className="past" style={{ flexGrow: STEPS_MAX - steps }} />
            <b><Bus size={18} aria-hidden /> {a.locationNo1 > 0 ? t('home.stopsLeft', { n: a.locationNo1 }) : t('home.soon')}</b>
            <span className="ahead" style={{ flexGrow: steps }} aria-hidden>
              {a.locationNo1 <= STEPS_MAX && Array.from({ length: steps }, (_, i) => <i key={i} />)}
            </span>
            <i className="end" />
          </div>
          <small>{t('bus.view.mine')}</small>
        </div>
      )}

      {walkMin && v ? (
        <button className={`hero-verdict ${v.kind}`} onClick={onWalk} aria-label={t('home.bus.walkLabel', { n: walkMin })}>
          🚶 {wx ? <>{wx} · {t('home.walkWx', { from: baseWalk ?? '', to: walkMin })}</> : t('home.walk', { n: walkMin })} · <b>{VERDICT[v.kind](v, t)}</b>
          {v2 && <span className="next"> · {t('home.bus.nextBus', { t: minText(band2!.eta, t), v: VERDICT[v2.kind](v2, t) })}</span>}
        </button>
      ) : band && (
        <button className="hero-verdict unset" onClick={onWalk}>🚶 {t('home.walkUnset')}</button>
      )}

      {advice && <div className="hero-advice">{advice.kind === 'crowd' ? '👥' : '💺'} {advice.text}</div>}
      {!!(chips.length || reports.length) && (
        <div className="hero-chips">
          {reports.map(r => <span key={r.text} className={`rp-chip ${r.tone}`} style={{ marginLeft: 0 }}><Megaphone size={13} aria-hidden /> {r.text}</span>)}
          {chips.map(c => <span key={c} className={`pill${accessible && c === lowText ? ' on' : ''}`}>{c}</span>)}
        </div>
      )}
      <div className="hero-actions">
        <button className="btn ghost" onClick={onOpen}>{t('home.bus.big')}</button>
        {onRide ? <button className="btn" onClick={onRide}>{t('home.bus.onBoard')}</button> : onAlert && <button className="btn ghost" onClick={onAlert}><Bell size={16} aria-hidden /> {t('home.bus.alert')}</button>}
        {onReport && <button className="btn ghost" onClick={onReport}><Megaphone size={16} aria-hidden /> {t('home.bus.report')}</button>}
      </div>
    </section>
  );
}
