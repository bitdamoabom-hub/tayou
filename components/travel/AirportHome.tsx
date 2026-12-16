'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRightLeft,
  Bus,
  Check,
  ChevronRight,
  Clock,
  CreditCard,
  ExternalLink,
  Footprints,
  Moon,
  Navigation,
  Radio,
  Search,
  ShieldAlert,
  Sun,
  Zap,
} from 'lucide-react';
import type { LatLng } from '@/lib/geo.ts';
import { sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { airportSkySvg } from '@/lib/travel/airport-sky-svg.ts';
import {
  ICN_T1_REF,
  ICN_T2_REF,
  isAirportLateNight,
  kstClock,
  type TerminalId,
} from '@/lib/travel/geo-zone.ts';
import {
  AIRPORT_ESSENTIALS,
  convertFromKrw,
  DAY_ROUTES,
  formatKrw,
  matchAirline,
  OFFICIAL_LINKS,
  type AirportEssential,
  type AirportRouteKey,
  type CurrencyCode,
} from '@/lib/travel/icn-data.ts';
import { buildFallbackTransport, refreshTransportAt, type AirportTransportSummary } from '@/lib/travel/airport-api.ts';
import {
  buildOfflineBusLive,
  type AirportBusLiveSummary,
  type AirportBusRouteNo,
} from '@/lib/travel/airport-bus-live.ts';
import {
  anchorsFor,
  estimateAnchorFromGps,
  guideFromGate,
  type GateAnchorId,
  type WayfindTarget,
} from '@/lib/travel/icn-wayfinder.ts';
import type { AirportPoiId } from '@/lib/travel/icn-map-data.ts';
import { AREX_STATION_NAME } from '@/lib/station-names.ts';
import { secondsLeft, type SubwayLine } from '@/lib/subway.ts';
import { useLive } from '@/lib/use-live.ts';
import { useNow } from '@/lib/use-now.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherWord } from '@/lib/weather.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import Sheet, { goFromSheet } from '../Sheet.tsx';
import BusView, { type BusTarget } from '../BusView.tsx';
import AirportTerminalMap from './AirportTerminalMap.tsx';
import TransitCardCompare from './TransitCardCompare.tsx';
import TravelHacksStrip, { type HackAction } from './TravelHacksStrip.tsx';
import { compareExpressVsAllStop } from '@/lib/travel/travel-hacks.ts';
import { AIRPORT_AREA_IDS, AIRPORT_AREAS, type AirportAreaId } from '@/lib/travel/v3-plan.ts';

const ROUTE_TABS: AirportRouteKey[] = ['express', 'allstop', 'bus', 'taxi'];
const CHECK_IDS = ['wifi', 'earrival', 'sim', 'cash', 'card'] as const;

function platformKey(target: WayfindTarget, terminal: TerminalId): Key {
  if (target === 'arex_express') return 'icn.plat.arex_express';
  if (target === 'arex_allstop') return 'icn.plat.arex_allstop';
  return `icn.plat.${target}.${terminal}` as Key;
}

export default function AirportHome({
  terminal,
  pos,
  accuracy,
  currency,
  checklist,
  savedAnchor,
  targetArea = 'hongdae',
  forceLateNight,
  onSwitchTerminal,
  onSelectArea,
  onSwitchToCity,
  onToggleCheck,
  onPickAnchor,
}: {
  terminal: TerminalId;
  pos: LatLng | null;
  accuracy: number | null;
  currency: CurrencyCode;
  checklist: Record<string, boolean>;
  savedAnchor: GateAnchorId | null;
  targetArea?: AirportAreaId;
  forceLateNight?: boolean;
  onSwitchTerminal: (t: TerminalId) => void;
  onSelectArea?: (area: AirportAreaId) => void;
  onSwitchToCity: () => void;
  onToggleCheck: (id: string) => void;
  onPickAnchor: (id: GateAnchorId) => void;
}) {
  const t = useT();
  const now = useNow(30_000);
  const nowDate = useMemo(() => new Date(now), [now]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const lateNight = forceLateNight ?? (mounted ? isAirportLateNight(nowDate) : false);
  const kst = kstClock(nowDate);
  const scene: Scene | null = mounted ? (forceLateNight ? 'night' : sceneAt(nowDate)) : null;

  const termRef = terminal === 'T1' ? ICN_T1_REF : ICN_T2_REF;
  const weather = useWeather(termRef);
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? airportSkySvg(scene, wx) : ''), [scene, wx]);
  const wxWord = weather && weatherWord(weather, t);

  const router = useRouter();
  const areaSpec = AIRPORT_AREAS[targetArea];
  const areaName = t(`v3.area.${targetArea}` as Key);
  const [routeTab, setRouteTab] = useState<AirportRouteKey>(() => areaSpec.recommendedTab);
  const [busRoute, setBusRoute] = useState<'6001' | '6702'>(() => areaSpec.liveBusFallback);
  const prevTargetAreaRef = useRef<AirportAreaId>(targetArea);
  useEffect(() => {
    if (prevTargetAreaRef.current !== targetArea) {
      prevTargetAreaRef.current = targetArea;
      const spec = AIRPORT_AREAS[targetArea];
      setRouteTab(spec.recommendedTab);
      setBusRoute(spec.liveBusFallback);
      setMapPoiOverride(null);
    }
  }, [targetArea]);
  const handleSelectArea = (nextArea: AirportAreaId) => {
    prevTargetAreaRef.current = nextArea;
    onSelectArea?.(nextArea);
    const spec = AIRPORT_AREAS[nextArea];
    setRouteTab(spec.recommendedTab);
    setBusRoute(spec.liveBusFallback);
    setMapPoiOverride(null);
  };
  const [nightTarget, setNightTarget] = useState<WayfindTarget>('bus_n6701');
  const [mapPoiOverride, setMapPoiOverride] = useState<AirportPoiId | null>(null);
  const [airlineQ, setAirlineQ] = useState('');
  const [sheet, setSheet] = useState<'scam' | 'seoul' | 'rest' | 'step1' | 'step2' | 'cards' | AirportEssential | null>(null);
  const [liveBusTarget, setLiveBusTarget] = useState<BusTarget | null>(null);
  const routeRef = useRef<HTMLElement | null>(null);
  const mapRef = useRef<HTMLDivElement | null>(null);

  // Airport bus & AREX schedule / live API summary; recompute countdowns locally every 30s tick so departed rides never stay stale!
  const [rawTransport, setRawTransport] = useState<AirportTransportSummary>(() => buildFallbackTransport(terminal, nowDate));
  useEffect(() => {
    const ac = new AbortController();
    setRawTransport(buildFallbackTransport(terminal, new Date()));
    fetch(`/api/airport/transport?terminal=${terminal}`, { signal: ac.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!ac.signal.aborted && d?.slots) setRawTransport(d as AirportTransportSummary); })
      .catch(() => {});
    return () => ac.abort();
  }, [terminal]);

  const transport = useMemo(() => refreshTransportAt(rawTransport, nowDate), [rawTransport, nowDate]);

  // Poll existing live AREX All-Stop subway feed when viewing All-Stop tab or while All-Stop is still running in early late-night!
  const arexName = AREX_STATION_NAME[terminal];
  const pollArex = (!lateNight && routeTab === 'allstop') || (lateNight && transport.slots.allstop.runningNow);
  const arexLive = useLive(pollArex ? `/api/subway/arrivals?name=${encodeURIComponent(arexName)}` : null, d => {
    const ts = Date.now();
    let soonest: number | null = null;
    for (const l of (d.lines ?? []) as SubwayLine[]) {
      for (const dir of l.directions) {
        for (const tr of dir.trains) {
          const s = secondsLeft(tr, ts);
          if (s.sec !== null && !s.stale && (soonest === null || s.sec < soonest)) soonest = s.sec;
        }
      }
    }
    return soonest !== null ? Math.max(1, Math.round(soonest / 60)) : null;
  });

  // Poll cached live Seoul bus positions ONLY when viewing Bus tab or Late-Night (N6701) — 20s server cache keeps quota tiny!
  const activeBusNo: AirportBusRouteNo = lateNight ? 'N6701' : busRoute;
  const pollBusLive = lateNight || routeTab === 'bus';
  const busLiveRaw = useLive<AirportBusLiveSummary>(
    pollBusLive ? `/api/airport/bus-live?route=${activeBusNo}&terminal=${terminal}` : null,
    d => (d?.routeId ? (d as AirportBusLiveSummary) : buildOfflineBusLive(activeBusNo, terminal)),
    () => 25_000,
  );
  const busLive: AirportBusLiveSummary = busLiveRaw ?? buildOfflineBusLive(activeBusNo, terminal);

  const activeRoute = DAY_ROUTES[routeTab];
  const activeSlot = routeTab === 'express'
    ? transport.slots.express
    : routeTab === 'allstop'
      ? transport.slots.allstop
      : routeTab === 'bus'
        ? (busRoute === '6702' ? transport.slots.bus_6702 : transport.slots.bus_6001)
        : null;

  const activeWayfindTarget: WayfindTarget = lateNight
    ? nightTarget
    : routeTab === 'express'
      ? 'arex_express'
      : routeTab === 'allstop'
        ? 'arex_allstop'
        : routeTab === 'bus'
          ? (busRoute === '6702' ? 'bus_6702' : 'bus_6001')
          : 'taxi';

  // Inline 3-Layer Indoor Wayfinder directly synchronized with the selected transport tab!
  const anchors = anchorsFor(terminal);
  const gpsEst = useMemo(() => estimateAnchorFromGps(terminal, pos, accuracy), [terminal, pos, accuracy]);
  const defaultAnchor: GateAnchorId = useMemo(() => {
    if (savedAnchor && anchors.some(a => a.id === savedAnchor)) return savedAnchor;
    if (gpsEst) return gpsEst.anchor.id;
    return terminal === 'T1' ? 'T1_C' : 'T2_CENTER';
  }, [savedAnchor, gpsEst, anchors, terminal]);
  const [anchor, setAnchor] = useState<GateAnchorId>(defaultAnchor);
  useEffect(() => { setAnchor(defaultAnchor); }, [defaultAnchor]);

  const plan = useMemo(() => guideFromGate(terminal, anchor, activeWayfindTarget), [terminal, anchor, activeWayfindTarget]);
  const isGpsAnchor = !savedAnchor && gpsEst?.anchor.id === anchor;
  const matchedAirline = useMemo(() => matchAirline(airlineQ), [airlineQ]);

  const localizedPlatform = t(platformKey(activeWayfindTarget, terminal));
  const fareKrw = activeSlot ? activeSlot.fareKrw : activeRoute.fareKrw[terminal];
  const rideDurationMin = activeSlot ? activeSlot.durationMin : activeRoute.durationMin[terminal];
  const fareDisplay = activeRoute.fareMaxKrw
    ? `${formatKrw(fareKrw)}–${formatKrw(activeRoute.fareMaxKrw)}`
    : `${formatKrw(fareKrw)} (~${convertFromKrw(fareKrw, currency)})`;

  // Compute effective wait minutes + the following train/bus time in case walking takes longer than the current departure!
  const effectiveWaitMin: number | null = (() => {
    if (routeTab === 'taxi') return null;
    if (routeTab === 'allstop' && typeof arexLive === 'number') return arexLive;
    if (routeTab === 'bus' && busLive.live && typeof busLive.etaMin === 'number') return busLive.etaMin;
    return activeSlot?.waitMin ?? null;
  })();

  const afterNextTime: string | null = useMemo(() => {
    if (!activeSlot?.nextTime || !activeSlot.times.length) return null;
    const idx = activeSlot.times.indexOf(activeSlot.nextTime);
    return idx >= 0 && idx + 1 < activeSlot.times.length ? activeSlot.times[idx + 1] : null;
  }, [activeSlot]);

  // Hero Primary Number = ALWAYS Remaining Wait Time until next departure (NEVER ride duration!)
  const departureHero = (() => {
    if (routeTab === 'taxi') {
      return {
        eyebrow: t('icn.dep.nowLabel'),
        tag: null as string | null,
        isLive: true,
        primary: t('icn.dep.anytime'),
        clockText: localizedPlatform,
      };
    }
    if (routeTab === 'allstop' && typeof arexLive === 'number') {
      return {
        eyebrow: t('icn.dep.label'),
        tag: t('tr.liveTag'),
        isLive: true,
        primary: arexLive <= 1 ? t('icn.dep.arriving') : t('tr.inMin', { n: arexLive }),
        clockText: activeSlot?.nextTime ? t('icn.dep.at', { time: activeSlot.nextTime }) : localizedPlatform,
      };
    }
    if (routeTab === 'bus' && busLive.live && typeof busLive.etaMin === 'number') {
      return {
        eyebrow: t('icn.dep.label'),
        tag: t('tr.liveTag'),
        isLive: true,
        primary: busLive.etaMin <= 1 ? t('icn.dep.arriving') : t('tr.inMin', { n: busLive.etaMin }),
        clockText: activeSlot?.nextTime ? t('icn.dep.at', { time: activeSlot.nextTime }) : localizedPlatform,
      };
    }
    if (activeSlot && activeSlot.nextTime && activeSlot.waitMin !== null) {
      return {
        eyebrow: t('icn.dep.label'),
        tag: activeSlot.source === 'live' ? t('tr.liveTag') : t('tr.schedTag'),
        isLive: activeSlot.source === 'live',
        primary: activeSlot.waitMin === 0 ? t('icn.dep.soon') : t('tr.inMin', { n: activeSlot.waitMin }),
        clockText: t('icn.dep.at', { time: activeSlot.nextTime }),
      };
    }
    return {
      eyebrow: t('icn.dep.label'),
      tag: t('tr.schedTag'),
      isLive: false,
      primary: t('tr.ended'),
      clockText: localizedPlatform,
    };
  })();

  // Localized 3-Step Boarding & Ticket Directions for the currently selected mode
  const dirStep = plan.hallDirection === 'here'
    ? t('icn.wf.stepHere')
    : plan.hallDirection === 'lower_exit'
      ? t('icn.wf.stepLower')
      : t('icn.wf.stepHigher');

  const floorStep = (() => {
    if (activeWayfindTarget === 'arex_express') return t('icn.how.floor.arex_express');
    if (activeWayfindTarget === 'arex_allstop') return t('icn.how.floor.arex_allstop');
    if (activeWayfindTarget === 'taxi') return t('icn.how.floor.taxi', { exit: plan.useExit, platform: localizedPlatform });
    if (plan.goDownToB1) return t('icn.how.floor.bus_b1', { platform: localizedPlatform });
    return t('icn.how.floor.bus_1f', { exit: plan.useExit, platform: localizedPlatform });
  })();

  const payStep = (() => {
    if (activeWayfindTarget === 'arex_express') return t('icn.how.pay.arex_express');
    if (activeWayfindTarget === 'arex_allstop') return t('icn.how.pay.arex_allstop');
    if (activeWayfindTarget === 'taxi') return t('icn.how.pay.taxi');
    return terminal === 'T1' ? t('icn.how.pay.bus_T1') : t('icn.how.pay.bus_T2');
  })();

  const isTightCatch = effectiveWaitMin !== null && effectiveWaitMin < plan.walkMin;

  const expressCheck = useMemo(
    () => compareExpressVsAllStop(
      terminal,
      transport.slots.express.waitMin,
      typeof arexLive === 'number' ? arexLive : transport.slots.allstop.waitMin,
    ),
    [terminal, transport.slots.express.waitMin, transport.slots.allstop.waitMin, arexLive],
  );

  const handleHackAction = (act: HackAction) => {
    if (act === 'card_map') { focusPoiOnMap('card'); return; }
    if (act === 'card_cmp') { setSheet('cards'); return; }
    if (act === 'seoul') { setSheet('seoul'); return; }
    if (act === 'allstop') {
      if (!lateNight) setRouteTab('allstop');
      setMapPoiOverride(null);
      routeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const busLiveHeadline = (() => {
    if (!busLive.live) return null;
    if (busLive.status === 'arriving') {
      return t('icn.busLive.arriving', { term: terminal, plate: busLive.nearestPlateTail ?? '' });
    }
    if (busLive.status === 'en_route_t1') {
      return t('icn.busLive.enRouteT1', { plate: busLive.nearestPlateTail ?? '' });
    }
    if (busLive.status === 'at_t2_waiting') {
      return t('icn.busLive.atT2', { n: busLive.atT2Count, total: busLive.runningCount });
    }
    if (busLive.status === 'turning_around') {
      return t('icn.busLive.turning', {
        stop: busLive.nearestStopName ?? 'ICN',
        n: busLive.nearestStopsAway ?? 1,
      });
    }
    if (busLive.status === 'in_service') {
      return t('icn.busLive.inService', { total: busLive.runningCount });
    }
    return t('icn.busLive.none');
  })();

  const n6701Slot = transport.slots.bus_n6701;
  const allstopNightSlot = transport.slots.allstop;
  const essentialsShown = lateNight ? AIRPORT_ESSENTIALS.filter(e => e.open24h) : AIRPORT_ESSENTIALS.slice(0, 4);
  const simEss = AIRPORT_ESSENTIALS.find(e => e.id === 'sim')!;
  const atmEss = AIRPORT_ESSENTIALS.find(e => e.id === 'atm')!;
  const cardEss = AIRPORT_ESSENTIALS.find(e => e.id === 'card')!;

  const step1Done = !!checklist.sim;
  const step2Done = !!checklist.cash || !!checklist.card;
  const activeStep: 1 | 2 | 3 = !step1Done ? 1 : !step2Done ? 2 : 3;

  const openLiveBusSheet = () => {
    setLiveBusTarget({
      routeId: busLive.busTarget.routeId,
      routeName: busLive.busTarget.routeName,
      stationId: busLive.busTarget.stationId,
      staOrder: busLive.busTarget.staOrder,
      stopName: busLive.busTarget.stopName,
      region: 'seoul',
    });
  };

  const activeMapPoi: AirportPoiId = mapPoiOverride ?? activeWayfindTarget;

  const handleSelectMapPoi = (poi: AirportPoiId) => {
    if (poi === 'arex_express') { setMapPoiOverride(null); if (!lateNight) setRouteTab('express'); return; }
    if (poi === 'arex_allstop') { setMapPoiOverride(null); if (lateNight) setNightTarget('arex_allstop'); else setRouteTab('allstop'); return; }
    if (poi === 'bus_6001') { setMapPoiOverride(null); if (!lateNight) { setRouteTab('bus'); setBusRoute('6001'); } return; }
    if (poi === 'bus_6702') { setMapPoiOverride(null); if (!lateNight) { setRouteTab('bus'); setBusRoute('6702'); } return; }
    if (poi === 'bus_n6701') { setMapPoiOverride(null); if (lateNight) setNightTarget('bus_n6701'); return; }
    if (poi === 'taxi') { setMapPoiOverride(null); if (lateNight) setNightTarget('taxi'); else setRouteTab('taxi'); return; }
    setMapPoiOverride(poi);
  };

  const focusPoiOnMap = (poi: AirportPoiId) => {
    setSheet(null);
    setMapPoiOverride(poi);
    setTimeout(() => mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  };

  const inlineDirectionsBox = (
    <div ref={mapRef} className="tr-how-box" aria-label={t('icn.how.title')}>
      <div className="tr-how-head">
        <span className="tr-how-title"><Navigation size={14} aria-hidden /> {t('icn.how.title')}</span>
        <span className={`pill${isGpsAnchor ? ' on' : ''}`}>
          {isGpsAnchor ? t('icn.wf.gpsAuto') : `${terminal} · ${plan.from.hall} (${plan.from.exits})`}
        </span>
      </div>

      {/* Interactive 2D Touchable Terminal Floorplan (1F Arrivals <-> B1 Transit Center) */}
      <AirportTerminalMap
        terminal={terminal}
        anchor={anchor}
        selectedPoi={activeMapPoi}
        lateNight={lateNight}
        onPickAnchor={id => { setAnchor(id); onPickAnchor(id); }}
        onSelectPoi={handleSelectMapPoi}
        onCompareCards={() => setSheet('cards')}
      />

      {/* Target platform + walk time summary */}
      <div className="tr-wf-banner">
        <div>
          <span className="tr-wf-door">{t('icn.wf.exitDoor', { exit: plan.useExit })}</span>
          <strong>{localizedPlatform}</strong>
        </div>
        <span className="tr-wf-dist">{t('icn.wf.walkSummary', { m: plan.walkM, min: plan.walkMin })}</span>
      </div>

      {/* Exact 3-step instructions: Direction -> Floor/Gate Color -> Ticket/Pay */}
      <ol className="tr-wf-steps">
        <li>{dirStep}</li>
        <li>{floorStep}</li>
        <li>{payStep}</li>
      </ol>

      {/* Airline terminal quick-check + Naver Indoor Map */}
      <div className="tr-how-foot">
        <a className="tr-wf-naver" href={plan.naverUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} aria-hidden /> {t('icn.wf.naverIndoor')}
        </a>
        <div className="tr-airline">
          <Search size={14} aria-hidden />
          <input
            type="text"
            value={airlineQ}
            onChange={e => setAirlineQ(e.target.value)}
            placeholder={t('icn.wf.airlinePh')}
            aria-label={t('icn.wf.airlinePh')}
          />
          {matchedAirline && (
            <button
              type="button"
              className="tr-airline-hit"
              onClick={() => onSwitchTerminal(matchedAirline.terminal)}
            >
              {t('icn.wf.airlineMatch', { name: matchedAirline.name, code: matchedAirline.code, term: matchedAirline.terminal })}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const termNum = terminal === 'T1' ? '1' : '2';
  const fastestMin = DAY_ROUTES.express.durationMin[terminal];

  return (
    <div className="page tr-page">
      {/* Authentic Incheon International Airport (ICN) Aviation Header */}
      <header className={`hh tr-sky tr-air-sky${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="tr-air-top">
          <div className="tr-air-brand">
            <span className="hh-logo" aria-label="TAYOU">TA Y<em>O</em>U</span>
            <span className="tr-iata-pill">ICN</span>
          </div>
          <div className="tr-top-right">
            {weather && (
              <span className="tr-wx-pill">
                <b>{Math.round(weather.t1h) || 0}°</b>
                {wxWord && <span>{wxWord}</span>}
              </span>
            )}
            <button type="button" className="tr-mode-pill" onClick={onSwitchToCity}>
              🏙️ {t('tr.cityHome')}
            </button>
          </div>
        </div>

        {/* Aviation Boarding-Pass Route & Terminal Signage Bar */}
        <div className="tr-air-board">
          <div className="tr-air-route">
            <span className="tr-iata-code">ICN</span>
            <span className="tr-iata-dash" aria-hidden>✈</span>
            <span className="tr-iata-code">SEL</span>
            <span className="tr-air-clock">{kst.hhmm} KST</span>
          </div>
          <button
            type="button"
            className={`tr-term-sign${lateNight ? ' night' : ''}`}
            onClick={() => onSwitchTerminal(terminal === 'T1' ? 'T2' : 'T1')}
            aria-label={t('icn.switchTerm')}
          >
            {lateNight ? <Moon size={12} aria-hidden /> : <Sun size={12} aria-hidden />}
            <span>{t('icn.termSign', { num: termNum })}</span>
            <ArrowRightLeft size={11} aria-hidden />
          </button>
        </div>

        <div className="tr-air-hello">
          <h1>{lateNight ? t('icn.nightTitle') : t('icn.dayTitle')}</h1>
          <p className="tr-air-sub">{t('icn.heroSub', { num: termNum, min: fastestMin })}</p>
        </div>
      </header>

      <div className="tr-body">
        {/* Hotel-Area 1-Tap Personalized Advisor (TAYOU v3 Scene 05) */}
        {!lateNight && (
          <section className="tr-hero v3-area-card" aria-label={t('v3.area.title')}>
            <div className="tr-hero-top">
              <b style={{ fontSize: 14 }}>{t('v3.area.title')}</b>
              <span className="pill on">{t('v3.area.tag')}</span>
            </div>
            <div className="tr-chips tr-chips-sm" role="group" aria-label={t('v3.area.title')}>
              {AIRPORT_AREA_IDS.map(id => (
                <button
                  key={id}
                  type="button"
                  className={`tr-chip sm${targetArea === id ? ' on' : ''}`}
                  aria-pressed={targetArea === id}
                  onClick={() => handleSelectArea(id)}
                >
                  {t(`v3.area.${id}` as Key)}
                </button>
              ))}
            </div>
            <div className="v3-area-coach">
              <Zap size={14} aria-hidden />
              <span>
                {t(`v3.area.coach.${targetArea}` as Key, {
                  min: areaSpec.bestRideMin[terminal],
                  fare: formatKrw(areaSpec.bestFareKrw[terminal]),
                  gate: areaSpec.busGate[terminal],
                })}
              </span>
            </div>
          </section>
        )}

        {/* Step 1 -> 2 -> 3 Arrival Journey Flow (real foreign traveler order: SIM -> Cash/Card -> Escape Airport) */}
        <section className="tr-card tr-flow-card" aria-label={t('icn.flowTitle')}>
          <div className="tr-hero-top">
            <span className="tr-label">{t('icn.flowTitle')}</span>
            <span className="pill on">{terminal} · {t('icn.ozNote')}</span>
          </div>
          <div className="tr-flow-grid">
            <button
              type="button"
              className={`tr-flow-step${step1Done ? ' done' : activeStep === 1 ? ' now' : ''}`}
              onClick={() => setSheet('step1')}
            >
              <span className="tr-flow-num">{step1Done ? <Check size={12} aria-hidden /> : '1'}</span>
              <span className="tr-flow-emo" aria-hidden>📶</span>
              <b>{t('icn.flow1.t')}</b>
              <span className="muted">{t('icn.flow1.s')}</span>
            </button>
            <button
              type="button"
              className={`tr-flow-step${step2Done ? ' done' : activeStep === 2 ? ' now' : ''}`}
              onClick={() => setSheet('step2')}
            >
              <span className="tr-flow-num">{step2Done ? <Check size={12} aria-hidden /> : '2'}</span>
              <span className="tr-flow-emo" aria-hidden>💳</span>
              <b>{t('icn.flow2.t')}</b>
              <span className="muted">{t('icn.flow2.s')}</span>
            </button>
            <button
              type="button"
              className={`tr-flow-step${activeStep === 3 ? ' now' : ''}`}
              onClick={() => routeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              <span className="tr-flow-num">3</span>
              <span className="tr-flow-emo" aria-hidden>🚄</span>
              <b>{t('icn.flow3.t')}</b>
              <span className="muted">{t('icn.flow3.s')}</span>
            </button>
          </div>
        </section>

        {/* High-Visibility Transit Card Spotlight (Nov 23+: Foreign Card ₩15,000 = ₩10,000 Preloaded T-money at ICN T1/T2 B1!) */}
        <section className="tr-card tr-card-spot" aria-label={t('icn.cardSpot.title')}>
          <div className="tr-card-spot-top">
            <span className="tr-spot-badge">✨ {t('icn.cardSpot.badge')}</span>
            <Link className="tr-spot-more" href="/kit#cards">
              {t('v3.area.calcLink')}
            </Link>
          </div>
          <div className="tr-card-spot-body">
            <span className="tr-spot-ico" aria-hidden>💳</span>
            <div className="grow">
              <b>{t('icn.cardSpot.title')}</b>
              <p>{t('icn.cardSpot.sub', { val: convertFromKrw(15000, currency) })}</p>
            </div>
          </div>
          <div className="tr-spot-hack">
            💡 {t(terminal === 'T1' ? 'icn.cardSpot.hackT1' : 'icn.cardSpot.hackT2')}
          </div>
          <div className="tr-btn-row">
            <button type="button" className="btn" onClick={() => focusPoiOnMap('card')}>
              🗺️ {t('icn.cardSpot.mapBtn')}
            </button>
            <button type="button" className="btn ghost" onClick={() => setSheet('cards')}>
              💳 {t('icn.cardSpot.cmpBtn')}
            </button>
          </div>
        </section>

        {/* Step 3 Main Card: Remaining Time + Smart Catchability + Live Bus + INLINE Boarding & Ticket Directions */}
        {!lateNight ? (
          <section ref={routeRef} className="tr-card tr-route-card" aria-label={t('v3.area.routeTitle', { area: areaName })}>
            <div className="tr-hero-top">
              <span className="tr-label">3 · {t('v3.area.routeTitle', { area: areaName })}</span>
            </div>

            <div className="seg pick tr-rtabs" role="tablist" aria-label={t('icn.routeHead')}>
              {ROUTE_TABS.map(k => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={routeTab === k}
                  onClick={() => { setRouteTab(k); setMapPoiOverride(null); }}
                >
                  {t(`icn.tab.${k}`)}
                </button>
              ))}
            </div>

            {routeTab === 'bus' && (
              <div className="tr-chips tr-chips-sm" role="group" aria-label={t('icn.busLive.title')}>
                <button
                  type="button"
                  className={`tr-chip sm${busRoute === '6001' ? ' on' : ''}`}
                  aria-pressed={busRoute === '6001'}
                  onClick={() => { setBusRoute('6001'); setMapPoiOverride(null); }}
                >
                  {t('icn.bus.6001Tag')}
                </button>
                <button
                  type="button"
                  className={`tr-chip sm${busRoute === '6702' ? ' on' : ''}`}
                  aria-pressed={busRoute === '6702'}
                  onClick={() => { setBusRoute('6702'); setMapPoiOverride(null); }}
                >
                  {t('icn.bus.6702Tag')}
                </button>
              </div>
            )}

            <div className="tr-route-box">
              <div className="tr-route-row">
                <span className="tr-badge" style={{ background: activeRoute.colorVar }}>
                  {routeTab === 'bus' && busRoute === '6702' ? '6702' : t(`icn.route.${routeTab}.name`)}
                </span>
                {departureHero.tag && (
                  <span className={`tr-live-pill${departureHero.isLive ? ' live' : ''}`}>
                    {departureHero.isLive && <span className="live-dot" aria-hidden />}
                    {departureHero.tag}
                  </span>
                )}
              </div>

              {/* HERO = Remaining Time until Next Departure (never confused with ride duration!) */}
              <div className="tr-dep-hero">
                <div className="tr-dep-main">
                  <span className="tr-dep-eyebrow">{departureHero.eyebrow}</span>
                  <strong className="tr-big">{departureHero.primary}</strong>
                </div>
                <div className="tr-dep-side">
                  <b>{departureHero.clockText}</b>
                  {routeTab !== 'taxi' && <span className="muted">{localizedPlatform}</span>}
                </div>
              </div>

              {/* Smart Catchability Strip: compares live departure wait vs actual indoor walking time */}
              {effectiveWaitMin !== null && (
                <div className={`tr-catch-bar${isTightCatch ? ' tight' : ' ok'}`}>
                  <Footprints size={14} aria-hidden />
                  <span>
                    {isTightCatch
                      ? (afterNextTime
                          ? t('icn.how.tight', { walk: plan.walkMin, wait: effectiveWaitMin, next: afterNextTime })
                          : t('icn.how.tightNoNext', { walk: plan.walkMin }))
                      : t('icn.how.ok', { walk: plan.walkMin, m: plan.walkM })}
                  </span>
                </div>
              )}

              {/* Clearly Labeled Secondary Meta Pills: Ride Duration + Fare */}
              <div className="tr-meta-pills">
                <span className="tr-meta-pill">
                  <Clock size={13} aria-hidden />
                  {t('icn.dep.ride', { n: rideDurationMin })}
                </span>
                <span className="tr-meta-pill">
                  <CreditCard size={13} aria-hidden />
                  {fareDisplay}
                </span>
              </div>

              {/* Contextual Smart Fare & Transfer Coaching */}
              {routeTab === 'express' && expressCheck?.allstopBetter && transport.slots.express.waitMin !== null && (
                <div className="tr-route-tip amber">
                  <span>
                    💡 {t('icn.how.expressTip', {
                      wait: transport.slots.express.waitMin,
                      saved: formatKrw(expressCheck.savedKrw),
                    })}
                  </span>
                  <button
                    type="button"
                    className="tr-route-tip-btn"
                    onClick={() => { setRouteTab('allstop'); setMapPoiOverride(null); }}
                  >
                    {t('icn.how.switchAllstop')} ›
                  </button>
                </div>
              )}
              {routeTab === 'allstop' && (
                <div className="tr-route-tip teal">
                  <span>💡 {t('icn.how.allstopTip')}</span>
                </div>
              )}

              {/* Live Airport Bus Position Strip (Seoul TOPIS real-time GPS / stop progress) */}
              {routeTab === 'bus' && (
                <div className="tr-bus-live">
                  <div className="tr-bus-live-head">
                    <span className="tr-bus-live-title">
                      <Radio size={13} aria-hidden />
                      {t('icn.busLive.title')}
                    </span>
                    <button type="button" className="tr-bus-live-link" onClick={openLiveBusSheet}>
                      {t('icn.busLive.openMap')} <ChevronRight size={14} aria-hidden />
                    </button>
                  </div>
                  {busLiveHeadline && <p className="tr-bus-live-msg">{busLiveHeadline}</p>}
                  <div className="tr-corridor" aria-hidden>
                    {[
                      { id: 'in', label: t('icn.busLive.nodeIn'), count: busLive.approachingCount, here: false },
                      { id: 't2', label: t('icn.busLive.nodeT2'), count: busLive.atT2Count, here: terminal === 'T2' },
                      { id: 't1', label: t('icn.busLive.nodeT1'), count: busLive.atT1Count, here: terminal === 'T1' },
                      { id: 'seoul', label: t('icn.busLive.nodeSeoul'), count: busLive.headingSeoulCount, here: false },
                    ].map(n => (
                      <div key={n.id} className={`tr-corr-node${n.here ? ' here' : ''}${n.count > 0 ? ' active' : ''}`}>
                        <span className="tr-corr-badge">
                          {n.count > 0 ? <><Bus size={11} /> {t('icn.busLive.count', { n: n.count })}</> : '·'}
                        </span>
                        <span className="tr-corr-dot" />
                        <span className="tr-corr-lbl">{n.label}</span>
                        {n.here && <em className="tr-corr-here">{t('icn.busLive.here')}</em>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* INLINE Boarding Directions & Ticket Guide — answers "where do I walk, what floor/gate, where to buy?" right here! */}
              {inlineDirectionsBox}
            </div>
          </section>
        ) : (
          <section ref={routeRef} className="tr-card tr-night-hero" aria-label={t('icn.nightWarn')}>
            <div className="tr-warn-strip">⚠️ {t('icn.nightWarn')}</div>
            <div className="tr-night-list">
              {allstopNightSlot.runningNow && (
                <button
                  type="button"
                  className={`tr-night-row tr-night-btn${nightTarget === 'arex_allstop' ? ' on' : ''}`}
                  onClick={() => setNightTarget('arex_allstop')}
                >
                  <div className="grow">
                    <div className="tr-night-t">
                      <span className="tr-badge" style={{ background: DAY_ROUTES.allstop.colorVar }}>{t('icn.route.allstop.name')}</span>
                      <span className="pill on">
                        {typeof arexLive === 'number'
                          ? t('tr.inMin', { n: arexLive })
                          : allstopNightSlot.waitMin !== null
                            ? `${t('tr.inMin', { n: allstopNightSlot.waitMin })} (${allstopNightSlot.nextTime})`
                            : t('tr.open')}
                      </span>
                    </div>
                    <p className="muted">{t('icn.plat.arex_allstop')} · {t('icn.dep.ride', { n: allstopNightSlot.durationMin })}</p>
                  </div>
                  <div className="tr-night-r">
                    <b>{formatKrw(allstopNightSlot.fareKrw)}</b>
                  </div>
                </button>
              )}
              <div className={`tr-night-row${nightTarget === 'bus_n6701' ? ' on' : ''}`}>
                <div className="grow">
                  <button
                    type="button"
                    className="v3-pick-headbtn"
                    aria-pressed={nightTarget === 'bus_n6701'}
                    onClick={() => setNightTarget('bus_n6701')}
                  >
                    <div className="tr-night-t">
                      <span className="tr-badge" style={{ background: '#5b5ce6' }}>N6701</span>
                      <b>{t('icn.nightBusTitle')}</b>
                      {n6701Slot.waitMin !== null && n6701Slot.nextTime && (
                        <span className="pill on">{t('tr.inMin', { n: n6701Slot.waitMin })} · {n6701Slot.nextTime}</span>
                      )}
                    </div>
                    <p className="muted">
                      {t(platformKey('bus_n6701', terminal))} · {t('icn.dep.ride', { n: n6701Slot.durationMin })}
                    </p>
                    <div className="tr-warn-strip" style={{ marginTop: 6, fontSize: 11.5 }}>
                      ⚠️ {t('icn.nightBusNote', { gate: t(platformKey('bus_n6701', terminal)) })}
                    </div>
                  </button>
                  {busLiveHeadline && (
                    <button type="button" className="tr-bus-live-link" style={{ marginTop: 4 }} onClick={openLiveBusSheet}>
                      <Radio size={12} aria-hidden /> {busLiveHeadline} · {t('icn.busLive.openMap')} ›
                    </button>
                  )}
                </div>
                <div className="tr-night-r">
                  <b>{formatKrw(n6701Slot.fareKrw)}</b>
                </div>
              </div>
              <button
                type="button"
                className={`tr-night-row tr-night-btn${nightTarget === 'taxi' ? ' on' : ''}`}
                onClick={() => setNightTarget('taxi')}
              >
                <div className="grow">
                  <div className="tr-night-t"><b>🚕 {t('icn.nightTaxiTitle')}</b></div>
                  <p className="muted">{t(platformKey('taxi', terminal))} · {t('icn.dep.ride', { n: 60 })}</p>
                </div>
                <div className="tr-night-r">
                  <b>₩85k–105k</b>
                </div>
              </button>
              <button type="button" className="tr-night-row tr-night-btn" onClick={() => setSheet('rest')}>
                <div className="grow">
                  <div className="tr-night-t"><b>🛏️ {t('icn.nightRestTitle')}</b></div>
                  <p className="muted">{t('icn.nightRestNote')}</p>
                </div>
                <ChevronRight size={18} className="muted" aria-hidden />
              </button>
            </div>
            {inlineDirectionsBox}
          </section>
        )}

        {/* Scam Warning Strip */}
        <button type="button" className="tr-scam" onClick={() => setSheet('scam')}>
          <ShieldAlert size={18} aria-hidden />
          <span>{t('icn.scamWarn')}</span>
          <ChevronRight size={16} aria-hidden />
        </button>

        {/* Smart Korea Money & Time Hacks Carousel */}
        <TravelHacksStrip context="airport" terminal={terminal} onAction={handleHackAction} />

        {/* Right After Landing Checklist */}
        <div className="section-title"><span>{t('icn.checkTitle')}</span></div>
        <div className="tr-chips" role="group" aria-label={t('icn.checkTitle')}>
          {CHECK_IDS.map(id => {
            const on = !!checklist[id];
            return (
              <button
                key={id}
                type="button"
                className={`tr-chip${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => onToggleCheck(id)}
              >
                {on ? '✓ ' : '○ '}{t(`icn.chk.${id}`)}
              </button>
            );
          })}
        </div>

        {/* Terminal Essentials (Day 2x2 / Late-Night 24h Open List) */}
        <div className="section-title">
          <span>{lateNight ? t('icn.nightOpenTitle', { term: terminal }) : t('icn.essTitle', { term: terminal })}</span>
          <Link href="/kit">{t('nav.kit')} ›</Link>
        </div>
        {lateNight ? (
          <div className="tr-card tr-list-card">
            {essentialsShown.map(e => (
              <button key={e.id} type="button" className="tr-list-row" onClick={() => setSheet(e)}>
                <span className="tr-ico">{e.icon}</span>
                <div className="grow">
                  <b>{t(`icn.ess.${e.id}.t`)}</b>
                  <span className="muted">{e.location[terminal]}</span>
                </div>
                <span className="pill on">{t('tr.open')}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="tr-grid2">
            {essentialsShown.map(e => (
              <button key={e.id} type="button" className="tr-tile" onClick={() => setSheet(e)}>
                <div className="tr-tile-t">{e.icon} {t(`icn.ess.${e.id}.t`)}</div>
                <div className={`tr-tile-s${e.warn ? ' warn' : ''}`}>{t(`icn.ess.${e.id}.s`)}</div>
                <div className="tr-tile-loc">{e.location[terminal]}</div>
              </button>
            ))}
          </div>
        )}

        {/* Seoul Station Landing Cheatsheet */}
        <button type="button" className="tr-card tr-seoul-card" onClick={() => setSheet('seoul')}>
          <div className="grow">
            <b>🚉 {t('icn.seoulTitle')}</b>
            <p className="muted">{t('icn.seoulDesc')}</p>
          </div>
          <ChevronRight size={18} className="tr-accent" aria-hidden />
        </button>
      </div>

      {/* Bottom Sheets for Details & Step Guides */}
      {sheet === 'step1' && (
        <Sheet label={t('icn.flow1.t')} onClose={() => setSheet(null)}>
          <h2>📶 {t('icn.flow1.t')} ({terminal})</h2>
          <p className="tr-sheet-p"><b>{t('icn.chk.wifi')}:</b> AirportWiFi (free, no password)</p>
          <p className="tr-sheet-p"><b>{t('icn.ess.sim.t')}:</b> {simEss.location[terminal]} ({simEss.hours})</p>
          <p className="tr-geo-err" style={{ marginBottom: 12 }}>🛂 {t('icn.eArrivalRule')}</p>
          <div className="tr-btn-row">
            <button
              type="button"
              className="btn"
              onClick={() => { onToggleCheck('sim'); setSheet(null); }}
            >
              {step1Done ? t('icn.flowUndone') : `✓ ${t('icn.flowDone')}`}
            </button>
            <button type="button" className="btn ghost" onClick={() => focusPoiOnMap('sim')}>
              🗺️ {t('icn.map.showOnMap')}
            </button>
          </div>
          <a className="btn ghost block" style={{ marginTop: 8 }} href={OFFICIAL_LINKS.eArrival} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} aria-hidden /> {t('icn.chk.earrival')}
          </a>
        </Sheet>
      )}

      {sheet === 'step2' && (
        <Sheet label={t('icn.flow2.t')} onClose={() => setSheet(null)}>
          <h2>💳 {t('icn.flow2.t')} ({terminal})</h2>
          <div className="tr-rec-box" style={{ marginBottom: 12 }}>
            <b>✨ {t('icn.cardSpot.badge')}</b>
            <p style={{ margin: '4px 0 0' }}>{t('icn.cardSpot.body')}</p>
          </div>
          <p className="tr-sheet-p"><b>{t('icn.ess.atm.t')}:</b> {atmEss.location[terminal]} — {t('icn.ess.atm.s')}</p>
          <p className="tr-sheet-p"><b>{t('icn.ess.card.t')}:</b> {cardEss.location[terminal]}</p>
          <div className="tr-btn-row">
            <button
              type="button"
              className="btn"
              onClick={() => { onToggleCheck('card'); if (!checklist.cash) onToggleCheck('cash'); setSheet(null); }}
            >
              {step2Done ? t('icn.flowUndone') : `✓ ${t('icn.flowDone')}`}
            </button>
            <button type="button" className="btn ghost" onClick={() => focusPoiOnMap('card')}>
              🗺️ {t('icn.cardSpot.mapBtn')}
            </button>
          </div>
          <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => setSheet('cards')}>
            💳 {t('icn.cardSpot.cmpBtn')} ›
          </button>
        </Sheet>
      )}

      {sheet === 'cards' && (
        <Sheet label={t('tcard.title')} onClose={() => setSheet(null)} full>
          <h2>💳 {t('tcard.title')}</h2>
          <TransitCardCompare />
          <div className="tr-btn-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => focusPoiOnMap('card')}>
              🗺️ {t('icn.cardSpot.mapBtn')}
            </button>
            <button type="button" className="btn ghost" onClick={() => goFromSheet(router, '/kit#cards')}>
              {t('kit.secCard')} ›
            </button>
          </div>
        </Sheet>
      )}

      {sheet === 'scam' && (
        <Sheet label={t('icn.scamTitle')} onClose={() => setSheet(null)}>
          <h2>🚨 {t('icn.scamTitle')}</h2>
          <p className="tr-sheet-p">{t('icn.scamBody')}</p>
          <a className="btn block" href={OFFICIAL_LINKS.tel1330}>🆘 {t('kit.help1330')}</a>
        </Sheet>
      )}

      {sheet === 'seoul' && (
        <Sheet label={t('icn.seoulTitle')} onClose={() => setSheet(null)}>
          <h2>🚉 {t('icn.seoulTitle')}</h2>
          <ul className="tr-sheet-list">
            <li>{t('icn.seoulBody1')}</li>
            <li>{t('icn.seoulBody2')}</li>
            <li>{t('icn.seoulBody3')}</li>
            <li>{t('icn.seoulBody4')}</li>
          </ul>
          <button type="button" className="btn block" onClick={() => goFromSheet(router, '/kit#cards')}>
            {t('kit.secCard')} ›
          </button>
        </Sheet>
      )}

      {sheet === 'rest' && (
        <Sheet label={t('icn.nightRestTitle')} onClose={() => setSheet(null)}>
          <h2>🛏️ {t('icn.nightRestTitle')}</h2>
          <p className="tr-sheet-p">{t('icn.nightRestNote')}</p>
          <a className="btn block" href={OFFICIAL_LINKS.tel1330}>🆘 {t('kit.help1330')}</a>
        </Sheet>
      )}

      {sheet && typeof sheet === 'object' && (
        <Sheet label={t(`icn.ess.${sheet.id}.t`)} onClose={() => setSheet(null)}>
          <h2>{sheet.icon} {t(`icn.ess.${sheet.id}.t`)}</h2>
          <p className="tr-sheet-p"><b>{terminal}:</b> {sheet.location[terminal]}</p>
          <p className="muted">{sheet.hours} · {t(`icn.ess.${sheet.id}.s`)}</p>
          {sheet.id === 'card' && (
            <button type="button" className="btn block" onClick={() => goFromSheet(router, '/kit#cards')}>
              {t('kit.secCard')} ›
            </button>
          )}
          {sheet.id === 'help' && <a className="btn block" href={OFFICIAL_LINKS.tel1330}>📞 1330</a>}
          {sheet.id === 'sim' && (
            <a className="btn ghost block" href={OFFICIAL_LINKS.eArrival} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} aria-hidden /> {t('pre.i1.t')}
            </a>
          )}
        </Sheet>
      )}

      {/* Full Live Airport Bus Route & Map Sheet (reuses existing BusView!) */}
      {liveBusTarget && (
        <Sheet label={`${liveBusTarget.routeName} ${t('icn.busLive.title')}`} onClose={() => setLiveBusTarget(null)} full>
          <BusView target={liveBusTarget} />
        </Sheet>
      )}
    </div>
  );
}
