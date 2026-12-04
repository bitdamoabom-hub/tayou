'use client';
// One search for everything (시안 B), for the 지도 tab and the home: subway stations from 1 letter, bus stops and places from 2.
// Each search drops its answer when the text changes before it comes, so a slow answer never paints over a newer one.
import { useEffect, useState } from 'react';
import type { Place } from './attractions.ts';
import { distM, snapNear, type LatLng } from './geo.ts';
import type { Lang } from './i18n/index.ts';
import { PLACES_N } from './map-search.ts';
import { START } from './map-view.ts';
import { searchCity } from './region.ts';
import type { SubwayStation } from './subway.ts';
import type { Found } from '@/components/search-rows.tsx';

/** null = not searched yet. at: where I am; center: for the stops when that's unknown. places false: no place search (길찾기 is open). */
export function useSearchAll(q: string, { at, center, lang, places: withPlaces = true }: { at: () => LatLng | null; center?: () => LatLng | null; lang: Lang; places?: boolean }) {
  const [subway, setSubway] = useState<SubwayStation[] | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [stops, setStops] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState({ subway: false, places: false, stops: false });
  const text = q.trim();

  useEffect(() => {
    const searching = (on: boolean) => setBusy(b => ({ ...b, subway: on }));
    if (!text) { searching(false); return setSubway(null); }
    searching(true);
    const c = new AbortController();
    const id = setTimeout(async () => {
      const r = await fetch(`/api/subway/stations/search?q=${encodeURIComponent(text)}${searchCity(at())}`, { signal: c.signal }).then(r => r.json()).catch(() => null);
      if (c.signal.aborted) return;
      setSubway(r?.stations ?? []);
      searching(false);
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [text]);

  useEffect(() => {
    const searching = (on: boolean) => setBusy(b => ({ ...b, stops: on }));
    if (text.length < 2) { searching(false); return setStops(null); }
    searching(true);
    const c = new AbortController();
    const id = setTimeout(async () => {
      const here = at() ?? center?.() ?? null, n = snapNear(here ?? START);
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(text)}&near=${n.lng},${n.lat}${searchCity(at())}`, { signal: c.signal }).then(r => r.json()).catch(() => null);
      if (c.signal.aborted) return;
      setStops((r?.stations ?? []).map((s: Found) => (here ? { ...s, dist_m: distM(here, s) } : s)));
      searching(false);
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps -- at / center read a position, whenever asked

  // Places: Kakao + 서울 관광 명소 (/api/places), the closest few after the stations.
  useEffect(() => {
    const searching = (on: boolean) => setBusy(b => ({ ...b, places: on }));
    if (text.length < 2 || !withPlaces) { searching(false); return setPlaces(null); }
    searching(true);
    const c = new AbortController();
    const id = setTimeout(() => {
      const n = at();
      fetch(`/api/places?q=${encodeURIComponent(text)}&lang=${lang}${n ? `&near=${n.lng.toFixed(6)},${n.lat.toFixed(6)}` : ''}`, { signal: c.signal })
        .then(r => (r.ok ? r.json() : null)).then(d => { setPlaces(d?.places?.slice(0, PLACES_N) ?? []); searching(false); },
          () => { if (!c.signal.aborted) { setPlaces([]); searching(false); } }); // offline: stations and stops still show
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [text, lang, withPlaces]); // eslint-disable-line react-hooks/exhaustive-deps -- as above

  return { subway, places, stops, searching: busy.subway || busy.places || busy.stops };
}
