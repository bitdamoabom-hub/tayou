'use client';
// 외출 홈 (docs/design/home-samples-2026-12-22/9.html): the TAYOU header with 어디로 가세요?, then the stops and the station around me (HomeNear) — before
// my location is known, one button to find it; with a place picked, the ways there (HomeTrip).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Map, MapPin, Search, TrainFront, X } from 'lucide-react';
import { isClose, walkSec } from '@/lib/direct-route.ts';
import { distM, snapNear, type LatLng } from '@/lib/geo.ts';
import { nearPlaces } from '@/lib/near-stops.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherWord } from '@/lib/weather.ts';
import { stationName } from '@/lib/station-names.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Lang } from '@/lib/i18n/index.ts';
import type { GeoState } from '@/lib/nearby.ts';
import { saveRecent } from '@/lib/recent-places.ts';
import type { Place } from '@/lib/attractions.ts';
import HomeSearchSheet from './HomeSearchSheet.tsx';
import type { RailAlert } from './HomeAsk.tsx';
import HomeNear, { Approach, useNear, type BusAlert } from './HomeNear.tsx';
import HomeTrip, { HomeWalk } from './HomeTrip.tsx';
import { leaveSheet } from './Sheet.tsx';
import { stopPlace } from './search-rows.tsx';
import StationSheet, { type Station } from './StationSheet.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;
const nearKey = (p: LatLng) => (q => `${q.lng},${q.lat}`)(snapNear(p)); // one CDN copy for the people around

type Geo = { state: GeoState; ask: () => void };

/** pos null: no location yet — asking for it (geo.state 'unknown' = still finding out). modes: 집으로, 출근, beside the search. top: the ride and
 *  notice cards, under the header. */
export default function HomeOut({ pos, geo, modes, top, busAlert, railAlert, slot, onEmpty }: {
  pos: LatLng | null; geo: Geo; modes: ReactNode; top: ReactNode; busAlert: BusAlert; railAlert: RailAlert; slot: HTMLElement | null; onEmpty: () => void;
}) {
  const t = useT();
  const near = useNear(pos ? nearKey(pos) : null);
  const [stop, setStop] = useState<Station | null>(null); // the stop's sheet, over the home
  const [find, setFind] = useState(false); // the search sheet
  const [dest, setDest] = useState<Place | null>(null); // where I'm going: its ways in place of the stops
  const [look, setLook] = useState(false); // dest is a stop close by, only to see where it is: the map, no ways
  const nothing = useMemo(() => !!near && !!pos && !nearPlaces(pos, near.stops, near.station, new Set()).length, [near, pos]);
  useEffect(() => { if (nothing && !dest && !find) onEmpty(); }, [nothing, dest, find]); // eslint-disable-line react-hooks/exhaustive-deps -- onEmpty is a setter
  const go = (p: Place) => {
    saveRecent(p);
    if (!pos) return leaveSheet(() => { location.href = mapTo(p); }); // from where? the map asks
    setDest(p); setLook(false); setFind(false); setStop(null);
  };
  const close = !!pos && !!stop && isClose(pos, stop);
  return (
    <>
      {pos && dest ? (
        <section className="ho" aria-label={t('home.mode.out')}>
          {top}
          <div className="ho-top">
            <button type="button" className="ho-search" onClick={() => setFind(true)}><MapPin size={20} aria-hidden /><b className="ellipsis">{dest.name}</b></button>
            <button type="button" className="ho-x" onClick={() => setDest(null)} aria-label={t('home.trip.clear')}><X size={20} aria-hidden /></button>
          </div>
          {look ? <div className="htr"><HomeWalk from={pos} to={dest} sec={walkSec(distM(pos, dest))} /></div> : <HomeTrip key={dest.id} from={pos} to={dest} />}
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
            : pos && near && !nothing ? <HomeNear me={pos} near={near} paused={!!stop || find} onOpen={setStop} busAlert={busAlert} railAlert={railAlert} slot={slot} />
            : <Wait />}
        </section>
      )}
      {find && <HomeSearchSheet me={pos} onDest={go} onStop={s => { setFind(false); setStop(s); }} onClose={() => setFind(false)} />}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} close={close} onDirections={() => {
        if (!close) return go(stopPlace(stop, t));
        setDest(stopPlace(stop, t)); setLook(true); setStop(null);
      }} />}
    </>
  );
}

/** The app's name (the letters of docs/brand/tayou-icon-a3.svg) and the weather here. */
function Head({ pos }: { pos: LatLng | null }) {
  const t = useT();
  const w = useWeather(pos), word = w && weatherWord(w, t);
  return (
    <header className="hn-head">
      <h1><svg viewBox="32 204 444 92" role="img" aria-label="TAYOU"><path fill="currentColor" d="M60.04 292L60.04 208.93L81.16 208.93L81.16 292L60.04 292ZM34.43 226.51L34.43 208.34L106.76 208.34L106.76 226.51L34.43 226.51ZM107.19 292L139.63 208.34L160.05 208.34L192.14 292L170.08 292L145.89 221.67L153.56 221.67L128.78 292L107.19 292ZM126.89 277.37L126.89 260.61L173.03 260.61L173.03 277.37L126.89 277.37ZM257.48 262.03L225.5 208.34L249.69 208.34L274.12 251.88L257.13 251.88L281.55 208.34L305.27 208.34L273.06 262.03L257.48 262.03ZM255 292L255 253.41L276.13 253.41L276.13 292L255 292ZM438.04 293.3Q427.42 293.3 419.34 288.88Q411.25 284.45 406.77 276.54Q402.29 268.64 402.29 258.61L402.29 208.34L423.29 208.34L423.29 260.14Q423.29 264.62 425.24 267.87Q427.19 271.11 430.55 272.83Q433.91 274.54 438.04 274.54Q442.29 274.54 445.48 272.83Q448.66 271.11 450.55 267.93Q452.44 264.74 452.44 260.26L452.44 208.34L473.68 208.34L473.68 258.72Q473.68 268.75 469.19 276.6Q464.71 284.45 456.75 288.88Q448.78 293.3 438.04 293.3Z" /><path fill="var(--hn-o)" d="M351.48 293.53Q341.8 293.53 333.66 290.23Q325.52 286.93 319.44 281.03Q313.36 275.13 309.94 267.16Q306.52 259.2 306.52 249.99Q306.52 240.79 309.88 232.94Q313.25 225.09 319.26 219.19Q325.28 213.29 333.42 210.05Q341.57 206.8 351.24 206.8Q360.92 206.8 369.06 210.05Q377.2 213.29 383.22 219.19Q389.24 225.09 392.6 233Q395.96 240.91 395.96 250.11Q395.96 259.31 392.6 267.22Q389.24 275.13 383.22 281.09Q377.2 287.04 369.12 290.28Q361.04 293.53 351.48 293.53ZM351.24 274.65Q358.32 274.65 363.51 271.58Q368.71 268.52 371.54 262.98Q374.37 257.43 374.37 249.99Q374.37 244.56 372.77 240.08Q371.18 235.6 368.12 232.36Q365.05 229.11 360.8 227.34Q356.55 225.57 351.24 225.57Q344.16 225.57 338.97 228.57Q333.78 231.58 330.94 237.13Q328.11 242.68 328.11 249.99Q328.11 255.66 329.71 260.2Q331.3 264.74 334.37 267.99Q337.44 271.23 341.69 272.94Q345.93 274.65 351.24 274.65Z" /></svg></h1>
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
