'use client';
// The rows of the one search (lib/use-search-all.ts) and the destination each makes, for the 지도 tab and the home.
import { Bus, MapPin, TrainFront, Utensils } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import { formatDist, sideOf } from '@/lib/geo.ts';
import type { Lang, Tr } from '@/lib/i18n/index.ts';
import type { Hit } from '@/lib/map-search.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { stopKo, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import type { SubwayStation } from '@/lib/subway.ts';
import type { Suggestion } from './SearchSuggest.tsx';
import type { Station } from './StationSheet.tsx';

export type Found = Station & { dist_m?: number };
export type SearchHit = Hit<SubwayStation, Place, Found>;

// 길찾기 to a station or stop: the destination named in the screen's language.
export const stationPlace = (s: SubwayStation, t: Tr, lang: Lang): Place => ({ id: `sub:${s.name}`, name: stationLabel(s.name, lang), addr: '', cat: t('route.kindSubway'), lng: s.lng, lat: s.lat, dist: null });
export const stopPlace = (s: Station, t: Tr): Place => ({ id: `stop:${s.region}-${s.id}`, name: stopTitle(s), addr: '', cat: t('route.kindStop'), lng: s.lng, lat: s.lat, dist: null });

/** stops: every stop found, to tell same-name ones apart. */
export function hitRow(h: SearchHit, stops: Found[], t: Tr, lang: Lang): Suggestion {
  if (h.kind === 'subway') {
    const s = h.v;
    return { key: `sub-${s.name}`, title: stationName(s.name, lang), icon: <TrainFront aria-hidden />,
      meta: [lang === 'ko' ? null : s.name, s.lines.map(l => lineName(l, lang)).join(', '), s.realtime ? null : t('bus.map.timetable')].filter(Boolean).join(' · ') };
  }
  if (h.kind === 'place') {
    const p = h.v;
    return { key: `place-${p.id}`, title: p.name, icon: p.pick ? <Utensils aria-hidden /> : <MapPin aria-hidden />,
      meta: [p.pick ? t('route.pick') : null, lang === 'ko' || p.ko === p.name ? null : p.ko, p.cat, p.dist != null ? formatDist(p.dist) : null].filter(Boolean).join(' · ') };
  }
  const s = h.v, side = sideOf(s, stops.filter(o => o.name === s.name), t); // same-name stops: which one is which
  return { key: `${s.region}-${s.id}`, title: stopTitle(s), icon: <Bus aria-hidden />,
    meta: [stopKo(s), s.toward ? t('bus.dir', { dir: stopToward(s)! }) : side && t('bus.map.sideStop', { side }), t(s.region === 'seoul' ? 'bus.seoul' : 'bus.gyeonggi'), s.mobile_no?.trim(), s.dist_m != null ? formatDist(s.dist_m) : null]
      .filter(Boolean).join(' · ') };
}
