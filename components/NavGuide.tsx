'use client';
// Live 3D Navigation HUD & Motion Graphics (docs/superpowers / navigation_3d_plan.md).
// Full-bleed Turn-by-Turn HUD over MapLibre 3D (with 1-tap 2D Naver toggle), compass arrow,
// proportional journey progress bar, swipe step navigation, arrival check motion, and haptics.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import { Bell, Box, Bus, Check, ChevronLeft, ChevronRight, Compass, Footprints, Layers, Maximize2, Navigation, TrainFront, X } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import type { DirectOption } from '@/lib/direct-route.ts';
import type { ExitEscalator } from '@/lib/escalators.ts';
import { devPos, distM, formatDist, type LatLng } from '@/lib/geo.ts';
import { buzz, tapHaptic } from '@/lib/haptics.ts';
import { loadMe } from '@/lib/alerts-client.ts';
import { clock, type Lang, type Tr } from '@/lib/i18n/index.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { escArrow, type MapView } from '@/lib/map-view.ts';
import { headingFromOrientation, journeySegments, lerpAngle, relativeArrowDeg, remainingNavSec, shortestAngleDelta } from '@/lib/nav-math.ts';
import { walkHint } from '@/lib/route-hints.ts';
import { signKo } from '@/lib/sign-name.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { LINES } from '@/lib/subway.ts';
import type { TripLeg } from '@/lib/transit-trips.ts';
import { arrivedAt, guideSteps, transferDoor } from '@/lib/trip-guide.ts';
import type { TripOption } from '@/lib/trip-options.ts';
import type { TripState } from '@/lib/use-trip.ts';
import Nav3DMap from './Nav3DMap.tsx';
import ShowCard, { type ShowCardData } from './ShowCard.tsx';
import Tick from './Tick.tsx';
import { boardName, Chips, firstText, offName } from './TripSheet.tsx';

type Ride = DirectOption | TripLeg;
const mins = (s: number) => Math.max(1, Math.round(s / 60));
const exitSummary = (list: ExitEscalator[], t: Tr) => list.map(e => `${t('subway.esc.exitShort', { n: e.no })}${e.dir === 'both' ? '' : `(${escArrow(e.dir)})`}`).join(' · ');

const boardKo = (r: Ride, lang: Lang) => signKo(r.board.kind, r.board.kind === 'bus' ? r.board.stationName : r.board.name, boardName(r, lang));
const offKo = (r: Ride, lang: Lang) => signKo(r.board.kind, r.off.name, offName(r, lang));
const placeKo = (p: Place) => (p.ko && p.ko !== p.name ? p.ko : null);

type Props = {
  o: TripOption;
  to: Place;
  from: LatLng;
  view: MapView | null;
  secsAt: TripState['secsAt'];
  destExits: ExitEscalator[];
  onRide: (i: number) => void;
  onClose: () => void;
};

type OrientationEventWithWebkit = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

export default function NavGuide({ o, to, from, view, secsAt, destExits, onRide, onClose }: Props) {
  const t = useT();
  const lang = useLang();
  const steps = useMemo(() => guideSteps(o, to), [o.key, to.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const segs = useMemo(() => journeySegments(o, steps), [o, steps]);

  const [i, setI] = useState(0);
  const [dir, setDir] = useState<'init' | 'next' | 'prev'>('init');
  const [cleared, setCleared] = useState(false);
  const [pos, setPos] = useState<{ lng: number; lat: number; accuracy: number } | null>(null);
  const [noGps, setNoGps] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [needCompassPerm, setNeedCompassPerm] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [can3d, setCan3d] = useState(true);
  const [follow, setFollow] = useState(true);
  const [door, setDoor] = useState<{ car: number; door: number } | null>(null);
  const [paid, setPaid] = useState<boolean | null>(null);
  const [card, setCard] = useState<ShowCardData | null>(null);

  const step = steps[Math.min(i, steps.length - 1)];
  const viewRef = useRef(view);
  viewRef.current = view;
  const headingRef = useRef<number | null>(null);
  const arrowUnwrappedRef = useRef<number | null>(null);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const pillsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = pillsRef.current?.querySelector<HTMLElement>('.nav-pill.is-active');
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [i]);

  const goStep = (nextIdx: number, auto = false) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIdx));
    if (clamped === i) return;
    setDir(clamped > i ? 'next' : 'prev');
    setI(clamped);
    if (auto) {
      buzz(24);
      setCleared(true);
      setTimeout(() => setCleared(false), 950);
    } else {
      tapHaptic();
    }
  };

  // GPS tracking + auto-advance when arriving inside step circle
  useEffect(() => {
    const dev = devPos();
    if (dev) {
      const q = { ...dev, accuracy: 10 };
      setPos(q); setNoGps(false);
      viewRef.current?.setMe(q);
      return;
    }
    if (!navigator.geolocation) { setNoGps(true); return; }
    const id = navigator.geolocation.watchPosition(p => {
      const q = { lng: p.coords.longitude, lat: p.coords.latitude, accuracy: p.coords.accuracy };
      setPos(q); setNoGps(false);
      viewRef.current?.setMe(q);
      setI(k => {
        if (k < steps.length - 1 && arrivedAt(steps[k], q)) {
          setDir('next');
          buzz(24);
          setCleared(true);
          setTimeout(() => setCleared(false), 950);
          return k + 1;
        }
        return k;
      });
    }, () => setNoGps(true), { enableHighAccuracy: true, maximumAge: 4000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [steps]);

  // Device compass heading (Android immediate; iOS 13+ exposes requestPermission)
  useEffect(() => {
    const Ctor = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    if (!Ctor) return;
    if (typeof Ctor.requestPermission === 'function') setNeedCompassPerm(true);
    let lastEmit = 0;
    const onOrient = (ev: Event) => {
      const h = headingFromOrientation(ev as OrientationEventWithWebkit);
      if (h === null) return;
      const smoothed = headingRef.current === null ? h : lerpAngle(headingRef.current, h, 0.28);
      headingRef.current = smoothed;
      const now = performance.now();
      if (now - lastEmit >= 65) {
        lastEmit = now;
        setHeading(smoothed);
        setNeedCompassPerm(false);
      }
    };
    window.addEventListener('deviceorientationabsolute', onOrient, true);
    window.addEventListener('deviceorientation', onOrient, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onOrient, true);
      window.removeEventListener('deviceorientation', onOrient, true);
    };
  }, []);

  const toggleCompass = async () => {
    tapHaptic();
    const Ctor = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    if (needCompassPerm && typeof Ctor?.requestPermission === 'function') {
      try {
        const res = await Ctor.requestPermission();
        if (res === 'granted') { setNeedCompassPerm(false); setFollow(true); return; }
      } catch { /* ignored */ }
    }
    setFollow(f => !f);
  };

  // Screen wake lock while navigating
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl) return;
    let lock: { release(): Promise<void> } | null = null, alive = true;
    const acquire = () => {
      if (!alive || document.visibilityState !== 'visible') return;
      wl.request('screen').then(l => { if (alive) lock = l; else l.release().catch(() => {}); }, () => {});
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => { alive = false; document.removeEventListener('visibilitychange', acquire); lock?.release().catch(() => {}); };
  }, []);

  useEffect(() => { loadMe().then(m => setPaid(m ? m.plan === 'paid' : null), () => {}); }, []);

  // Frame underlying 2D map whenever 2D mode is active
  const before = (k: number | null) => (k === null ? o.rides[o.rides.length - 1].off : k === 0 ? from : o.rides[k - 1].off);
  useEffect(() => {
    if (!view || (is3d && can3d)) return;
    const pt = ([lng, lat]: [number, number]) => ({ lng, lat });
    view.frame(step.kind === 'ride' ? o.rides[step.ride].path.map(pt)
      : step.kind === 'board' ? [pt(o.rides[step.ride].path[0]), o.rides[step.ride].off]
      : [pos ?? before(step.kind === 'walk' ? step.next : null), step.to]);
  }, [view, i, is3d, can3d]); // eslint-disable-line react-hooks/exhaustive-deps

  // Subway → subway fast transfer door (preloaded from /api/route/transfer, fallback to /api/subway/fast)
  const prevRide = step.kind === 'board' && step.ride > 0 ? o.rides[step.ride - 1] : null;
  const curRide = step.kind === 'board' ? o.rides[step.ride] : null;
  const preDoor = prevRide && 'xferDoor' in prevRide ? prevRide.xferDoor ?? null : null;
  const change = prevRide?.board.kind === 'subway' && curRide?.board.kind === 'subway' ? { prev: prevRide.board, cur: curRide.board } : null;
  useEffect(() => {
    if (preDoor) { setDoor(preDoor); return; }
    setDoor(null);
    if (!change) return;
    const c = new AbortController();
    fetch(`/api/subway/fast?name=${encodeURIComponent(change.cur.name)}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null))
      .then(d => d && setDoor(transferDoor(d.transfers ?? [], LINES[change.prev.lineId]?.name ?? '', LINES[change.cur.lineId]?.name ?? '', change.cur.heading, change.prev.updn)), () => {});
    return () => c.abort();
  }, [preDoor, change?.cur.name, change?.prev.lineId, change?.prev.updn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live walk metrics (use live GPS when reasonably close to planned leg, else planned leg start)
  const plannedStart = step.kind === 'walk' ? before(step.next) : from;
  const liveOrigin = step.kind === 'walk' && pos && distM(pos, step.to) < 3000 ? pos : plannedStart;
  const walkDist = step.kind === 'walk' ? distM(liveOrigin, step.to) : 0;
  const walkMins = step.kind === 'walk' ? mins(pos && distM(pos, step.to) < 3000 ? Math.max(30, Math.round((walkDist * 1.2) / (4500 / 3600))) : step.sec) : 0;
  const rawArrowDeg = step.kind === 'walk' ? relativeArrowDeg(liveOrigin, step.to, heading) : 0;
  const arrowDeg = (() => {
    if (step.kind !== 'walk') { arrowUnwrappedRef.current = null; return 0; }
    const prev = arrowUnwrappedRef.current;
    const next = prev === null ? rawArrowDeg : prev + shortestAngleDelta(prev, rawArrowDeg);
    arrowUnwrappedRef.current = next;
    return next;
  })();
  const etaClock = clock(lang, Date.now() + remainingNavSec(o, steps, i, step.kind === 'walk' ? liveOrigin : null) * 1000);

  // Active accent color for HUD header
  const stepRide = step.kind === 'board' || step.kind === 'ride' ? o.rides[step.ride]
    : step.kind === 'walk' && step.next !== null ? o.rides[step.next] : null;
  const hudAccent = step.kind === 'board' || step.kind === 'ride'
    ? (stepRide?.color ?? 'var(--c-bus)')
    : step.kind === 'end' ? '#16a34a' : 'var(--accent)';

  const nextSecOf = (r: Ride) => secsAt(r)?.find(s => s >= 0) ?? null;
  const etaEl = (r: Ride) => {
    const s = nextSecOf(r);
    const urgent = s !== null && s <= 120;
    return <b className={`nav-eta${urgent ? ' urgent' : ''}`}><Tick>{firstText(t, s)}</Tick></b>;
  };

  // Foreigner "Show in big Korean" card payload
  const koBoard = (r: Ride) => (r.board.kind === 'subway' ? stationLabel(r.board.name, 'ko') : r.board.stationName);
  const stepCard: ShowCardData = step.kind === 'walk'
    ? (step.next === null
      ? { ko: to.ko || to.name, sub: to.ko && to.ko !== to.name ? to.name : to.addr || null, prompt: t('route.showGo') }
      : { ko: koBoard(o.rides[step.next]), sub: boardName(o.rides[step.next], lang), prompt: t('route.showGo') })
    : step.kind === 'board'
      ? { ko: koBoard(o.rides[step.ride]), sub: boardName(o.rides[step.ride], lang), prompt: t('route.showGo') }
      : step.kind === 'ride'
        ? { ko: o.rides[step.ride].board.kind === 'subway' ? stationLabel(o.rides[step.ride].off.name, 'ko') : o.rides[step.ride].off.name,
            sub: offName(o.rides[step.ride], lang), prompt: t('route.showOff') }
        : { ko: to.ko || to.name, sub: to.ko && to.ko !== to.name ? to.name : to.addr || null, prompt: t('route.showGo') };

  // Swipe handlers on bottom dock
  const onTouchStart = (e: TouchEvent) => {
    const p = e.touches[0];
    if (p) swipeRef.current = { x: p.clientX, y: p.clientY };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const s = swipeRef.current, p = e.changedTouches[0];
    swipeRef.current = null;
    if (!s || !p) return;
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && i < steps.length - 1) goStep(i + 1);
      else if (dx > 0 && i > 0) goStep(i - 1);
    }
  };

  const walkH = step.kind === 'walk' ? walkHint(o.rides, step.next, to.id.startsWith('sub:')) : null;
  const walkExits = walkH ? [
    walkH.leaveExit && t('route.leaveExit', { no: walkH.leaveExit }),
    walkH.enterExit && t('route.enterExit', { no: walkH.enterExit }),
  ].filter(Boolean).join(' · ') : '';

  return (
    <div className={`nav-root${is3d && can3d ? ' mode-3d' : ''}`} role="region" aria-label={t('route.navLive')}>
      {is3d && can3d && (
        <Nav3DMap
          o={o} from={from} to={to} steps={steps} stepIndex={i}
          pos={pos} heading={heading} follow={follow} lang={lang}
          onUserDrag={() => setFollow(false)}
          onUnavailable={() => { setCan3d(false); setIs3d(false); }}
        />
      )}

      {/* Top Turn-by-Turn Floating HUD */}
      <header className={`nav-hud${dir === 'init' ? '' : ` nav-anim-${dir}`}`} key={`hud-${i}`} style={{ '--nav-c': hudAccent } as CSSProperties}>
        <div className="nav-hud-bar">
          <span className="nav-hud-live"><i className="live-dot" />{t('route.navLive')} · {i + 1}/{steps.length}</span>
          <span className="nav-hud-eta">{t('route.arrive', { time: etaClock })}</span>
        </div>

        {step.kind === 'walk' && (() => {
          const next = step.next === null ? null : o.rides[step.next];
          return (
            <div className="nav-hud-main">
              <div className="nav-compass" aria-hidden="true">
                <div className="nav-compass-arrow" style={{ transform: `rotate(${arrowDeg}deg)` }}>
                  <Navigation size={24} fill="currentColor" strokeWidth={2} />
                </div>
              </div>
              <div className="nav-hud-txt">
                <div className="nav-hud-dist">
                  <b><Tick>{formatDist(walkDist)}</Tick></b>
                  <span>{t('route.walkAll', { n: walkMins })}</span>
                </div>
                <div className="nav-hud-title">
                  {walkH?.xfer
                    ? `${t('route.xferTo', { line: lineName(LINES[walkH.xfer.toLineId]?.name ?? '', lang) })} · ${next ? boardName(next, lang) : to.name}`
                    : t('route.guideWalkTo', { name: next ? boardName(next, lang) : to.name })}
                </div>
                {(next ? boardKo(next, lang) : placeKo(to)) && (
                  <div className="nav-hud-ko" lang="ko">{next ? boardKo(next, lang) : placeKo(to)}</div>
                )}
              </div>
            </div>
          );
        })()}

        {step.kind === 'board' && (() => {
          const r = o.rides[step.ride];
          return (
            <div className="nav-hud-main">
              <div className="nav-badge-ic" style={{ background: hudAccent }}>
                {r.board.kind === 'subway' ? lineName(LINES[r.board.lineId]?.name ?? '', lang).slice(0, 3) : (r.routes?.[0]?.routeName ?? r.board.routeName)}
              </div>
              <div className="nav-hud-txt">
                <div className="nav-hud-title">{t('route.getOn', { name: boardName(r, lang) })}</div>
                {boardKo(r, lang) && <div className="nav-hud-ko" lang="ko">{boardKo(r, lang)}</div>}
                <div className="nav-hud-sub">
                  <Chips rides={[r]} />
                  {r.board.kind === 'subway' && r.board.heading && <span>{t('alerts.toward', { name: stationName(r.board.heading, lang) })}</span>}
                  {etaEl(r)}
                </div>
              </div>
            </div>
          );
        })()}

        {step.kind === 'ride' && (() => {
          const r = o.rides[step.ride];
          return (
            <div className="nav-hud-main">
              <div className="nav-badge-ic" style={{ background: hudAccent }}>
                {r.board.kind === 'subway' ? lineName(LINES[r.board.lineId]?.name ?? '', lang).slice(0, 3) : (r.routes?.[0]?.routeName ?? r.board.routeName)}
              </div>
              <div className="nav-hud-txt">
                <div className="nav-hud-title">{t('route.getOff', { name: offName(r, lang) })}</div>
                {offKo(r, lang) && <div className="nav-hud-ko" lang="ko">{offKo(r, lang)}</div>}
                <div className="nav-ride-track" aria-label={t('route.stopsMin', { n: r.stops, m: mins(r.ride) })}>
                  <i className="nrt-start" />
                  <span className="nrt-bar"><i className="nrt-mover" /></span>
                  <i className="nrt-end" />
                  <span className="nrt-meta">{t('route.stopsMin', { n: r.stops, m: mins(r.ride) })}</span>
                </div>
              </div>
            </div>
          );
        })()}

        {step.kind === 'end' && (
          <div className="nav-hud-main">
            <div className="nav-done-ic" aria-hidden="true">
              <Check size={26} strokeWidth={3} />
            </div>
            <div className="nav-hud-txt">
              <div className="nav-hud-title">{t('route.guideArrived', { name: to.name })}</div>
              {placeKo(to) && <div className="nav-hud-ko" lang="ko">{placeKo(to)}</div>}
            </div>
          </div>
        )}

        {/* Exit / Fast transfer highlight strip inside HUD */}
        {(walkExits || walkH?.xfer?.door || (step.kind === 'board' && door)) && (
          <div className="nav-hud-chip">
            {walkExits && <span>{walkExits}</span>}
            {walkH?.xfer?.door && <span>{t('route.fastXfer', walkH.xfer.door)}</span>}
            {step.kind === 'board' && door && <span>{t('route.guideDoor', door)}</span>}
          </div>
        )}
      </header>

      {/* Auto-arrival celebratory toast */}
      {cleared && (
        <div className="nav-cleared" role="status" aria-live="polite">
          <Check size={18} strokeWidth={3} aria-hidden /> {t('route.guideNextBtn')}
        </div>
      )}

      {/* Right Thumb Control Stack */}
      <div className="nav-ctrls">
        {can3d && (
          <button type="button" className={`nav-ctrl${is3d ? ' on' : ''}`} aria-pressed={is3d}
            onClick={() => { tapHaptic(); setIs3d(v => !v); }} aria-label={t(is3d ? 'route.nav2d' : 'route.nav3d')}>
            {is3d ? <Box size={18} aria-hidden /> : <Layers size={18} aria-hidden />}
            <span>{is3d ? '3D' : '2D'}</span>
          </button>
        )}
        <button type="button" className={`nav-ctrl${follow ? ' on' : ''}`} aria-pressed={follow}
          onClick={toggleCompass} aria-label={t(needCompassPerm ? 'route.navCompassAsk' : follow ? 'route.navFollow' : 'route.navNorth')}>
          <Compass size={18} aria-hidden />
          <span>{needCompassPerm ? 'N' : follow ? '↑' : 'N'}</span>
        </button>
        <button type="button" className="nav-ctrl" onClick={() => { tapHaptic(); setCard(stepCard); }} aria-label={t('route.showCard')}>
          <Maximize2 size={17} aria-hidden />
        </button>
        <button type="button" className="nav-ctrl close" onClick={() => { tapHaptic(); onClose(); }} aria-label={t('route.guideEnd')}>
          <X size={19} aria-hidden />
        </button>
      </div>

      {/* Bottom Compact Navigation Dock (swipeable) */}
      <section className="nav-dock" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {/* Pill Route Stepper (시안 A: 캡슐 타임라인) */}
        <div className="nav-pills" ref={pillsRef} role="tablist" aria-label={t('route.title')}>
          {segs.map((seg, idx) => {
            const isActive = i === seg.stepIndex || (step.kind === 'board' && seg.stepIndex === i + 1);
            const isDone = i > seg.stepIndex;
            const ride = seg.rideIndex !== null ? o.rides[seg.rideIndex] : null;
            const isSubway = ride?.board.kind === 'subway';
            const label = ride
              ? (ride.board.kind === 'subway'
                  ? lineName(LINES[ride.board.lineId]?.name ?? '', lang)
                  : (ride.routes?.[0]?.routeName ?? ride.board.routeName))
              : t(seg.isTransferWalk ? 'route.navXfer' : 'route.navWalk');
            const segColor = seg.kind === 'ride' ? (seg.color ?? 'var(--c-bus)') : 'var(--accent)';
            const isWalkActive = isActive && seg.kind === 'walk';
            const jumpTarget = seg.kind === 'ride' && steps[seg.stepIndex - 1]?.kind === 'board' && i !== seg.stepIndex - 1
              ? seg.stepIndex - 1
              : seg.stepIndex;
            return (
              <div className="nav-pill-item" key={seg.stepIndex}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`nav-pill${isActive ? ' is-active' : isDone ? ' is-done' : ' is-todo'}${isWalkActive ? ' is-walk' : ''}`}
                  style={{ '--pill-c': segColor } as CSSProperties}
                  onClick={() => goStep(jumpTarget)}
                >
                  {isDone ? <Check size={12} strokeWidth={3} aria-hidden />
                    : seg.kind === 'walk' ? <Footprints size={12} aria-hidden />
                    : isSubway ? <TrainFront size={12} aria-hidden />
                    : <Bus size={12} aria-hidden />}
                  <span className="nav-pill-lbl">{label}</span>
                  {isActive && <span className="nav-pill-min">{t('route.navMin', { n: seg.kind === 'walk' ? walkMins : mins(seg.sec) })}</span>}
                </button>
                {idx < segs.length - 1 && <ChevronRight size={13} className="nav-pill-sep" aria-hidden />}
              </div>
            );
          })}
        </div>

        <div className={`nav-dock-body${dir === 'init' ? '' : ` nav-anim-${dir}`}`} key={`dock-${i}`}>
          {/* Secondary context row (next ride on walk, escalator exits on final walk, GPS hint) */}
          {step.kind === 'walk' && step.next !== null && (
            <div className="nav-next-row">
              <span className="muted"><Footprints size={14} aria-hidden /> {t('route.guideNext')}</span>
              <Chips rides={[o.rides[step.next]]} />
              {etaEl(o.rides[step.next])}
            </div>
          )}
          {step.kind === 'walk' && step.next === null && o.rides[o.rides.length - 1]?.board.kind === 'subway' && destExits.length > 0 && (
            <div className="nav-next-row esc">{t('subway.esc.tripHint', { list: exitSummary(destExits, t) })}</div>
          )}
          {noGps && <p className="muted nav-gps">{t('route.guideNoGps')}</p>}
          {paid === false && (step.kind === 'board' || step.kind === 'ride') && step.ride < o.rides.length - 1 && (
            <p className="muted nav-gps">{t('route.guidePaid')}</p>
          )}

          {/* Primary context-aware CTA + Prev/Next */}
          <div className="nav-dock-acts">
            {i > 0 && (
              <button type="button" className="nav-step-btn" onClick={() => goStep(i - 1)} aria-label={t('route.guidePrev')}>
                <ChevronLeft size={20} aria-hidden />
              </button>
            )}

            {step.kind === 'walk' && (
              <button type="button" className="btn nav-cta" onClick={() => goStep(i + 1)}>
                {t('route.navArrivedStep')} <ChevronRight size={18} aria-hidden />
              </button>
            )}

            {(step.kind === 'board' || step.kind === 'ride') && (
              <button type="button" className="btn nav-cta" onClick={() => { tapHaptic(); onRide(step.ride); }}>
                <Bell size={18} aria-hidden /> {t('route.rideAlert')}
              </button>
            )}

            {step.kind === 'end' && (
              <button type="button" className="btn nav-cta" onClick={() => { tapHaptic(); onClose(); }}>
                <Check size={18} aria-hidden /> {t('route.guideEnd')}
              </button>
            )}

            {i < steps.length - 1 && step.kind !== 'walk' && (
              <button type="button" className="nav-step-btn next" onClick={() => goStep(i + 1)} aria-label={t('route.guideNextBtn')}>
                <ChevronRight size={20} aria-hidden />
              </button>
            )}
          </div>
        </div>
      </section>

      {card && <ShowCard {...card} onClose={() => setCard(null)} />}
    </div>
  );
}
