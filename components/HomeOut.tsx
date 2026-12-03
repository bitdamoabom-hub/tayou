'use client';
// 외출 홈 (docs/superpowers/specs/2026-12-04-outing-home-design.md): 어디 가세요?, then the stops near me with their buses (HomeStops) —
// or, with a place picked, the ways there (HomeTrip).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bus, Clock, MapPin, Search, TrainFront, X } from 'lucide-react';
import { isClose, walkSec } from '@/lib/direct-route.ts';
import { distM, snapNear, type LatLng } from '@/lib/geo.ts';
import { stationName } from '@/lib/station-names.ts';
import { useT } from '@/lib/i18n/client.tsx';
import type { Lang } from '@/lib/i18n/index.ts';
import type { GeoState } from '@/lib/nearby.ts';
import { readRecent, saveRecent } from '@/lib/recent-places.ts';
import type { Place } from '@/lib/attractions.ts';
import HomeSearchSheet from './HomeSearchSheet.tsx';
import HomeStops, { useNearStops } from './HomeStops.tsx';
import HomeTrip, { HomeWalk } from './HomeTrip.tsx';
import { leaveSheet } from './Sheet.tsx';
import { stopPlace } from './search-rows.tsx';
import StationSheet, { type Station } from './StationSheet.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;
const nearKey = (p: LatLng) => (q => `${q.lng},${q.lat}`)(snapNear(p)); // one CDN copy for the people around
const RECENT = 3;

/** pos null: no location yet — the same frame, asking for it (geo.state 'unknown' = still finding out). */
export default function HomeOut({ pos, geo, onEmpty }: { pos: LatLng | null; geo: { state: GeoState; ask: () => void }; onEmpty: () => void }) {
  const t = useT();
  const stops = useNearStops(pos ? nearKey(pos) : null);
  const [stop, setStop] = useState<Station | null>(null); // the stop's sheet, over the home
  const [find, setFind] = useState(false); // the search sheet
  const [recent, setRecent] = useState<Place[]>([]);
  useEffect(() => { if (!find) setRecent(readRecent().slice(0, RECENT)); }, [find]); // the search sheet can remove some
  const [dest, setDest] = useState<Place | null>(null); // where I'm going: its ways in place of the stops
  const [look, setLook] = useState(false); // dest is a stop close by, only to see where it is: the map, no ways
  useEffect(() => { if (stops && !stops.length && !dest && !find) onEmpty(); }, [stops, dest, find]); // eslint-disable-line react-hooks/exhaustive-deps -- onEmpty is a setter
  const go = (p: Place) => {
    setRecent(saveRecent(p).slice(0, RECENT));
    if (!pos) return leaveSheet(() => { location.href = mapTo(p); }); // from where? the map asks
    setDest(p); setLook(false); setFind(false); setStop(null);
  };
  const close = !!pos && !!stop && isClose(pos, stop);
  return (
    <section className="ho" aria-label={t('home.mode.out')}>
      <div className="ho-top">
        <button type="button" className="ho-search" onClick={() => setFind(true)}>
          {dest ? <><MapPin size={20} aria-hidden /><b className="ellipsis">{dest.name}</b></> : <><Search size={20} aria-hidden /><span>{t('home.out.ask')}</span></>}
        </button>
        {dest && <button type="button" className="ho-x" onClick={() => setDest(null)} aria-label={t('home.trip.clear')}><X size={20} aria-hidden /></button>}
      </div>
      {!dest && recent.length > 0 && (
        <div className="ho-recent" role="group" aria-label={t('route.recent')}>
          {recent.map(p => <button key={p.id} type="button" onClick={() => go(p)}><Clock size={14} aria-hidden /><span className="ellipsis">{p.name}</span></button>)}
        </div>
      )}
      {!pos ? (geo.state === 'unknown' ? <div className="skeleton ho-skel" /> : geo.state === 'denied' || geo.state === 'unsupported' ? (
        <div className="ho-noloc">
          <b>{t('home.pick.locOff')}</b>
          <p>{t('home.out.denied')}</p>
          <div className="ho-noloc-btns">
            <Link className="btn" href="/map?find=1"><Bus size={16} aria-hidden /> {t('home.pick.findStop')}</Link>
            <Link className="btn ghost" href="/subway"><TrainFront size={16} aria-hidden /> {t('home.pick.findStation')}</Link>
          </div>
        </div>
      ) : (
        <div className="ho-noloc">
          <p>{t('home.out.noPos')}</p>
          <button type="button" className="btn" onClick={geo.ask}><MapPin size={16} aria-hidden /> {t('home.out.allow')}</button>
        </div>
      ))
      : dest && look ? <div className="htr"><HomeWalk from={pos} to={dest} sec={walkSec(distM(pos, dest))} /></div>
      : dest ? <HomeTrip key={dest.id} from={pos} to={dest} />
      : stops === null ? <div className="skeleton ho-skel" /> : stops.length > 0 && <HomeStops me={pos} stops={stops} paused={!!stop || find} onOpen={setStop} />}
      {find && <HomeSearchSheet me={pos} onDest={go} onStop={s => { setFind(false); setStop(s); }} onClose={() => setFind(false)} />}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} close={close} onDirections={() => {
        if (!close) return go(stopPlace(stop, t));
        setDest(stopPlace(stop, t)); setLook(true); setStop(null);
      }} />}
    </section>
  );
}
