'use client';
// 외출 홈 (docs/design/home-samples-2026-12-22/9.html): the TAYOU header with 어디로 가세요?, then the stops and the station around me (HomeNear) — before
// my location is known, one button to find it; with a place picked, the ways there (HomeTrip) or the stops and stations around it (Around).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Map, MapPin, Search, TrainFront, X } from 'lucide-react';
import { isClose, walkSec } from '@/lib/direct-route.ts';
import { distM, snapNear, type LatLng } from '@/lib/geo.ts';
import { nearPlaces } from '@/lib/near-stops.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherWord } from '@/lib/weather.ts';
import { stationName } from '@/lib/station-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang } from '@/lib/i18n/index.ts';
import type { GeoState } from '@/lib/nearby.ts';
import { saveRecent } from '@/lib/recent-places.ts';
import type { Place } from '@/lib/attractions.ts';
import HomeSearchSheet from './HomeSearchSheet.tsx';
import Wordmark from './Wordmark.tsx';
import type { RailAlert } from './HomeAsk.tsx';
import type { OnLook } from './HomeMap.tsx';
import HomeNear, { Approach, loadNear, placeLabel, useNear, type BusAlert } from './HomeNear.tsx';
import HomeTrip, { HomeWalk } from './HomeTrip.tsx';
import { leaveSheet } from './Sheet.tsx';
import { stopPlace } from './search-rows.tsx';
import StationSheet, { type Station } from './StationSheet.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;
const nearKey = (p: LatLng) => (q => `${q.lng},${q.lat}`)(snapNear(p)); // one CDN copy for the people around

const PIN = 'pin:'; // the id of a point picked on the map

type Geo = { state: GeoState; ask: () => void };

/** dot: pos in smaller steps, for my dot on the map (lib/use-geo.ts). pos null: no location yet — asking for it (geo.state 'unknown' = still finding out). modes: 집으로, 출근, beside the search. top: the ride and
 *  notice cards, under the header. */
export default function HomeOut({ pos, dot, geo, modes, top, busAlert, railAlert, slot, onEmpty }: {
  pos: LatLng | null; dot: LatLng | null; geo: Geo; modes: ReactNode; top: ReactNode; busAlert: BusAlert; railAlert: RailAlert; slot: HTMLElement | null; onEmpty: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const near = useNear(pos ? nearKey(pos) : null);
  const [stop, setStop] = useState<Station | null>(null); // the stop's sheet, over the home
  const [find, setFind] = useState(false); // the search sheet
  const [dest, setDest] = useState<Place | null>(null); // where I'm going: its ways in place of the stops
  const [view, setView] = useState<'way' | 'around' | 'walk'>('way'); // of dest; walk: a stop close by, only to see where it is: the map, no ways
  const none = useMemo(() => !!near && !!pos && !nearPlaces(pos, near.stops, near.station, new Set()).length, [near, pos]);
  const nothing = none && near!.near === nearKey(pos!); // else the stops here are still on their way
  useEffect(() => { if (nothing && !dest && !find) onEmpty(); }, [nothing, dest, find]); // eslint-disable-line react-hooks/exhaustive-deps -- onEmpty is a setter
  const go = (p: Place) => {
    saveRecent(p);
    setDest(p); setView(pos ? 'way' : 'around'); setFind(false); setStop(null);
  };
  const directions = (p: Place) => (pos ? go(p) : leaveSheet(() => { location.href = mapTo(p); })); // from where? the map asks
  // 여기 주변 보기: a point of the map as the place picked, named after the first place there. Loaded first: with nothing there the map stays.
  const look: OnLook = async (p, signal) => {
    const got = await loadNear(nearKey(p), signal), first = nearPlaces(p, got.stops, got.station, new Set())[0];
    if (signal.aborted) return null;
    if (!first) return got.failed ? 'bus.map.loadFail' : 'home.look.noneHere';
    setDest({ id: `${PIN}${p.lng},${p.lat}`, name: t('home.look.near', { name: placeLabel(first, lang) }), addr: '', cat: '', lng: p.lng, lat: p.lat, dist: null });
    setView('around'); setStop(null);
    return null;
  };
  const close = !!pos && !!stop && isClose(pos, stop);
  return (
    <>
      {dest ? (
        <section className="ho" aria-label={t('home.mode.out')}>
          {top}
          <div className="ho-top">
            <button type="button" className="ho-search" onClick={() => setFind(true)}><MapPin size={20} aria-hidden /><b className="ellipsis">{dest.name}</b></button>
            <button type="button" className="ho-x" onClick={() => setDest(null)} aria-label={t('home.trip.clear')}><X size={20} aria-hidden /></button>
          </div>
          {view !== 'walk' && (
            <div className="seg pick" role="group" aria-label={dest.name}>
              <button type="button" aria-pressed={view === 'way'} onClick={() => (pos ? setView('way') : directions(dest))}>{t('home.look.way')}</button>
              <button type="button" aria-pressed={view === 'around'} onClick={() => setView('around')}>{t('home.look.around')}</button>
            </div>
          )}
          {view === 'around' ? <Around key={dest.id} at={dest} paused={!!stop || find} onOpen={setStop} onLook={look} busAlert={busAlert} railAlert={railAlert} />
            : pos && (view === 'walk' ? <div className="htr"><HomeWalk from={pos} to={dest} sec={walkSec(distM(pos, dest))} /></div> : <HomeTrip key={dest.id} from={pos} to={dest} />)}
        </section>
      ) : (
        <section className="hn" aria-label={t('home.mode.out')}>
          <Head pos={pos} />
          <div className="hn-find-row"><div className="hn-bar-in">
            <button type="button" className="hn-find" onClick={() => setFind(true)}><Search size={20} aria-hidden /><span>{t('home.near.ask')}</span></button>
            {modes}
          </div></div>
          <div className="hn-top">{top}</div>
          {!pos && geo.state !== 'unknown' ? <Ask geo={geo} />
            : pos && near && !none ? <HomeNear me={pos} dot={dot ?? pos} near={near} paused={!!stop || find} onOpen={setStop} onLook={look} busAlert={busAlert} railAlert={railAlert} slot={slot} />
            : <Wait />}
        </section>
      )}
      {find && <HomeSearchSheet me={pos} onDest={go} onStop={s => { setFind(false); setStop(s); }} onClose={() => setFind(false)} />}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} close={close} onDirections={() => {
        if (!close) return directions(stopPlace(stop, t));
        setDest(stopPlace(stop, t)); setView('walk'); setStop(null);
      }} />}
    </>
  );
}

/** The home's list for a place picked instead of for me. Its own useNear: with the home's, coming back would judge the stops there as mine. */
function Around({ at, ...rest }: { at: Place; paused: boolean; onOpen: (s: Station) => void; onLook: OnLook; busAlert: BusAlert; railAlert: RailAlert }) {
  const t = useT();
  const near = useNear(nearKey(at));
  const none = useMemo(() => !!near && !nearPlaces(at, near.stops, near.station, new Set()).length, [near, at]);
  return (
    <div className="hn">
      {!near ? <Wait /> : none ? <p className="ho-none">{t(near.failed ? 'bus.map.loadFail' : 'home.look.none')}</p>
        : <HomeNear me={at} from={at.id.startsWith(PIN) ? t('home.look.spot') : at.name} near={near} slot={null} {...rest} />}
    </div>
  );
}

/** The app's name and the weather here. */
function Head({ pos }: { pos: LatLng | null }) {
  const t = useT();
  const w = useWeather(pos), word = w && weatherWord(w, t);
  return (
    <header className="hn-head">
      <h1><Wordmark /></h1>
      {w && <p><b>{Math.round(w.t1h) || 0}°</b>{word && <span>{word}</span>}<small>{t('home.hero.wxSrc')}</small></p>}
    </header>
  );
}

function Wait() {
  return <><div className="hn-map" /><div className="hn-panel" aria-busy>{[0, 1, 2, 3].map(i => <div key={i} className="hn-skel" />)}</div></>;
}

/** The first visit: what the app does, and the one tap it needs. */
function Ask({ geo }: { geo: Geo }) {
  const t = useT();
  const [asked, setAsked] = useState(false);
  const off = geo.state === 'denied' || geo.state === 'unsupported';
  return (
    <div className="hn-ask">
      <h2>{t(off ? 'home.pick.locOff' : 'home.near.title')}</h2>
      <p>{t(off ? 'home.out.denied' : 'home.near.desc')}</p>
      {!off && <Approach away={5} bell />}
      {!off && <button type="button" className="hn-go" disabled={asked} onClick={() => { setAsked(true); geo.ask(); }}><MapPin size={20} aria-hidden /> {t(asked ? 'home.near.finding' : 'home.near.locate')}</button>}
      <Link className={off ? 'hn-go first' : 'hn-alt'} href="/map?find=1"><Map size={20} aria-hidden /> {t('home.near.pickOnMap')}</Link>
      {off && <Link className="hn-alt" href="/subway"><TrainFront size={20} aria-hidden /> {t('home.pick.findStation')}</Link>}
    </div>
  );
}
