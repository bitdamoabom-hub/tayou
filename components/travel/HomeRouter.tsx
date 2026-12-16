'use client';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useGeo, type GeoError } from '@/lib/use-geo.ts';
import {
  detectTravelZone,
  parseSimPreset,
  resolveHomeScreen,
  simCoords,
  terminalFromZone,
  type SimPreset,
  type TerminalId,
  type TravelZone,
} from '@/lib/travel/geo-zone.ts';
import {
  DEFAULT_PROFILE,
  patchTripProfile,
  readHotel,
  readTripProfile,
  saveHotel,
  subscribeTripProfile,
  type TripProfile,
} from '@/lib/travel/trip-profile.ts';
import type { HomePlace } from '@/lib/prefs.ts';
import { useT } from '@/lib/i18n/client.tsx';
import AirportHome from './AirportHome.tsx';
import TravelHome from './TravelHome.tsx';
import PreArrivalHome from './PreArrivalHome.tsx';

const SETTLE_MAX_MS = 2200;

class HomeErrorBoundary extends Component<
  { title: string; retryLabel: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.error('[HomeRouter]', err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page tr-page tr-locating">
        <div className="tr-card tr-err-card" role="alert">
          <b>{this.props.title}</b>
          <button type="button" className="btn block" onClick={() => this.setState({ failed: false })}>
            {this.props.retryLabel}
          </button>
        </div>
      </div>
    );
  }
}

export default function HomeRouter() {
  const t = useT();
  const geo = useGeo();
  const [hydrated, setHydrated] = useState(false);
  const [settled, setSettled] = useState(false);
  const [profile, setProfile] = useState<TripProfile>(DEFAULT_PROFILE);
  const [hotel, setHotel] = useState<HomePlace | null>(null);
  const [sim, setSim] = useState<SimPreset | null>(null);
  const lastResolvedZone = useRef<TravelZone>('unknown');

  useEffect(() => {
    setProfile(readTripProfile());
    setHotel(readHotel());
    if (typeof window !== 'undefined') setSim(parseSimPreset(window.location.search));
    setHydrated(true);
    return subscribeTripProfile(next => {
      setProfile(next);
      setHotel(readHotel());
    });
  }, []);

  // Wait cleanly for initial GPS resolution (up to SETTLE_MAX_MS) so PreArrivalHome never flashes before jumping.
  useEffect(() => {
    if (!hydrated || settled) return;
    const resolvedImmediately =
      !!sim
      || profile.viewMode !== 'auto'
      || !!geo.pos
      || !!geo.error
      || (geo.state !== 'unknown' && !geo.loading);
    if (resolvedImmediately) {
      setSettled(true);
      return;
    }
    const timer = setTimeout(() => setSettled(true), SETTLE_MAX_MS);
    return () => clearTimeout(timer);
  }, [hydrated, settled, sim, profile.viewMode, geo.pos, geo.error, geo.state, geo.loading]);

  // Always merge against latest localStorage profile so Onboarding/Kit/Trip updates are never clobbered.
  const updateProfile = (patch: Partial<TripProfile>) => {
    setProfile(patchTripProfile(patch));
  };

  const simPos = useMemo(() => (sim ? simCoords(sim) : null), [sim]);
  const effPos = sim ? simPos : geo.pos;
  const effAcc = sim ? 15 : geo.accuracy;

  const rawZone = detectTravelZone(effPos);
  if (rawZone !== 'unknown') lastResolvedZone.current = rawZone;
  // Lock last valid GPS zone so transient GPS timeouts/errors never bounce the user back to PreArrivalHome.
  const zone: TravelZone = sim ? rawZone : (rawZone !== 'unknown' ? rawZone : lastResolvedZone.current);

  const waitingForInitialGps = !hydrated || (!settled && !sim && profile.viewMode === 'auto' && zone === 'unknown');

  if (waitingForInitialGps) {
    return (
      <div className="page tr-page tr-locating" aria-busy="true" aria-live="polite">
        <div className="tr-locating-card">
          <div className="tr-locating-dot" aria-hidden />
          <span>{t('geo.locating')}</span>
        </div>
      </div>
    );
  }

  const screen = sim === 'icn_t2_day' || sim === 'icn_t1_night'
    ? 'airport'
    : sim === 'seoul'
      ? 'city'
      : sim === 'abroad' || sim === 'unknown'
        ? 'pre'
        : resolveHomeScreen(zone, profile.viewMode);

  // User's manual terminal switch always wins, even in ?sim= demo mode.
  const simDefaultTerm: TerminalId = sim === 'icn_t1_night' ? 'T1' : 'T2';
  const terminal: TerminalId = profile.terminalOverride ?? (sim ? simDefaultTerm : terminalFromZone(zone, 'T2'));

  const handleRetryGps = () => {
    setSim(null);
    lastResolvedZone.current = 'unknown';
    updateProfile({ viewMode: 'auto' });
    geo.ask();
  };

  const renderScreen = (geoError: GeoError | null) => {
    if (screen === 'airport') {
      return (
        <AirportHome
          terminal={terminal}
          pos={effPos}
          accuracy={effAcc}
          currency={profile.currency}
          checklist={profile.checklist}
          savedAnchor={profile.arrivalGate}
          targetArea={profile.targetArea}
          forceLateNight={sim === 'icn_t1_night' ? true : sim === 'icn_t2_day' ? false : undefined}
          onSwitchTerminal={term => updateProfile({ terminalOverride: term, arrivalGate: null })}
          onSelectArea={area => updateProfile({ targetArea: area })}
          onSwitchToCity={() => { setSim(null); updateProfile({ viewMode: 'city' }); }}
          onToggleCheck={id => updateProfile({ checklist: { ...readTripProfile().checklist, [id]: !readTripProfile().checklist[id] } })}
          onPickAnchor={id => updateProfile({ arrivalGate: id })}
        />
      );
    }

    if (screen === 'city') {
      return (
        <TravelHome
          pos={effPos}
          geo={geo}
          hotel={hotel}
          currency={profile.currency}
          tripDay={profile.tripDay}
          onSaveHotel={p => { saveHotel(p); setHotel(p); }}
          onSwitchToAirport={() => { setSim(null); updateProfile({ viewMode: 'airport' }); }}
        />
      );
    }

    return (
      <PreArrivalHome
        currency={profile.currency}
        stayDays={profile.stayDays}
        targetArea={profile.targetArea}
        airlineCode={profile.airlineCode}
        terminalOverride={profile.terminalOverride}
        geoError={geoError}
        geoLoading={geo.loading}
        onUpdateSim={patch => updateProfile(patch)}
        onPickAirport={() => { setSim(null); updateProfile({ viewMode: 'airport' }); }}
        onPickCity={() => { setSim(null); updateProfile({ viewMode: 'city' }); }}
        onRetryGps={handleRetryGps}
      />
    );
  };

  return (
    <HomeErrorBoundary title={t('geo.fallbackTitle')} retryLabel={t('geo.fallbackRetry')}>
      {renderScreen(geo.error)}
    </HomeErrorBoundary>
  );
}
