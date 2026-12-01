// What the 지도 tab draws, so the same screen runs on Kakao (normal) or OpenStreetMap (when Kakao fails, lib/osm-view.ts).
import { keptMap } from './kakao.ts';
import { MARKER_H, MARKER_TIP, MARKER_W, markerStep, stopMarkerSvg } from './stop-marker.ts';
import { LINES, type SubwayStation } from './subway.ts';
import type { ExitEscalator } from './escalators.ts';
import type { LatLng } from './geo.ts';
import type { Lang, Tr } from './i18n/index.ts';
import { stationLabel, stationShort } from './station-names.ts';
import { stopTitle, stopToward } from './stop-names-client.ts';
import { tripLines, type MapTrip } from './route-line.ts';
import type { NearPlace } from './attractions.ts';

export type MapStop = LatLng & { name: string; heading?: number | null; toward?: string | null };
export type MapFood = LatLng & { id: string; name: string; rating: number; tierEmoji?: string; tierColor?: string; votes?: number };

export interface MapView {
  /** Bus stops (replaces the last set, hides subway/food pins). */
  showStops<T extends MapStop>(stops: T[], onPick: (s: T) => void): void;
  /** Subway stations, the active one (or first) marked (replaces the last set, hides bus/food pins). */
  showStations(list: SubwayStation[], onPick: (name: string) => void, activeName?: string | null): void;
  /** Local food picks (replaces stops/stations; [] = none), `picked` (pick id) highlighted. */
  showFoods(list: MapFood[], onPick: (id: string) => void, picked?: string | null): void;
  setMe(p: LatLng): void;
  setCircle(c: LatLng | null, r?: number): void;
  setHighlight(p: LatLng | null): void;
  /** Street level at p (close = tighter exit-level zoom). */
  center(p: LatLng, close?: boolean): void;
  /** Frame these points, leaving room for the search bar and the bottom card. */
  fit(points: LatLng[]): void;
  getCenter(): LatLng;
  /** 길찾기: a way (walking dashed, rides in colour, get-on/off dots, the destination pin), framed above the sheet; stops and the
   *  radius circle are taken off while it shows (the screen redraws them after). null = take the way off. */
  showTrip(trip: MapTrip | null): void;
  /** 길찾기: 서울 관광 명소 near the destination (replaces the last set; [] = none), `picked` (a code) ringed. Shown only zoomed in
   *  to about a 1 km view: further out the eight of them pile onto the destination pin. */
  showPlaces(list: NearPlace[], onPick: (p: NearPlace) => void, picked?: string | null): void;
  /** Escalator exits around a chosen station or trip drop-off (replaces the last set; [] = none), `picked` (exit no) ringed. */
  showExits(list: ExitEscalator[], onPick: (e: ExitEscalator) => void, picked?: string | null): void;
  /** Frame these points above the 길찾기 sheet. */
  frame(points: LatLng[]): void;
  /** Leaving the screen: take off what this screen drew. */
  detach(): void;
}

export const START = { lat: 37.5547, lng: 126.9707 }; // 서울역 (used when location is denied; was 수원역 until 11-28)
export const PAD = { top: 150, right: 60, bottom: 170, left: 60 };
export const ME_HTML = '<div style="width:16px;height:16px;border-radius:50%;background:#1f7aec;border:3px solid #fff;box-shadow:0 0 0 2px rgba(31,122,236,.35)"></div>';
export const PICK_HTML = '<div style="width:22px;height:22px;margin-bottom:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#e5484d;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>';
/** The 길찾기 destination: no stop icon under it, so its tip (the rotated corner, ~6 px below the box) is on the place. */
export const DEST_HTML = PICK_HTML.replace('margin-bottom:30px', 'margin-bottom:6px');
export const CIRCLE = { color: '#1f7aec', line: 0.6, fill: 0.06 };

export const WALK_COLOR = '#6b7280';
export const busColor = (el: Element) => getComputedStyle(el).getPropertyValue('--c-bus').trim() || '#16a34a';
export const dotHtml = (color: string) => `<div class="rp-dot" style="border-color:${color}"></div>`;
/** Everything a way passes, to frame it. */
export const tripPoints = (t: MapTrip): LatLng[] => [t.from, t.to, ...t.rides.flatMap(r => r.path.map(([lng, lat]) => ({ lng, lat })))];
export const PLACE_LEVEL = 6, PLACE_ZOOM = 13.5; // Kakao level / OSM zoom at which attraction pins show (~1 km across)
/** Map padding with a way showing: the 길찾기 sheet covers about the lower half. */
export const tripPad = (el: HTMLElement) => ({ top: 130, right: 40, bottom: Math.round(el.clientHeight * 0.5) + 20, left: 40 });
const LANDMARK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V10M19 21V10M9 21v-6h6v6M2 10l10-6 10 6"/></svg>';
const UTENSILS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';

/** A local food pick pin on the map: 5-tier colored pill with tier emoji + votes/rating or short name (full name when picked). */
export function foodPin(f: MapFood, picked: boolean, onPick: (id: string) => void, t: Tr): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `food-pin${picked ? ' on' : ''}`;
  if (f.tierColor && !picked) b.style.background = f.tierColor;
  if (f.tierEmoji) {
    const em = document.createElement('span');
    em.className = 'food-pin-em';
    em.textContent = f.tierEmoji;
    b.append(em);
  } else {
    const ico = document.createElement('span');
    ico.className = 'food-pin-ico';
    ico.innerHTML = UTENSILS;
    b.append(ico);
  }
  if ((f.votes ?? 0) > 0) {
    const v = document.createElement('span');
    v.className = 'food-pin-r';
    v.textContent = `+${f.votes}`;
    b.append(v);
  } else if (f.rating > 0) {
    const r = document.createElement('span');
    r.className = 'food-pin-r';
    r.textContent = `★${f.rating}`;
    b.append(r);
  }
  if (picked || ((f.votes ?? 0) <= 0 && f.rating <= 0)) {
    const nm = document.createElement('span');
    nm.className = 'food-pin-nm';
    nm.textContent = picked ? f.name.slice(0, 16) : f.name.slice(0, 6);
    b.append(nm);
  }
  b.setAttribute('aria-label', f.rating > 0 ? t('town.mapFood', { name: f.name, rating: f.rating }) : `${t('route.pick')} ${f.name}`);
  b.onclick = e => { e.stopPropagation(); onPick(f.id); };
  return b;
}

/** An attraction pin: icon and name as one button. */
export function placePin(p: NearPlace, picked: boolean, onPick: (p: NearPlace) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `att-pin${picked ? ' on' : ''}`;
  b.innerHTML = `<span class="att-ico">${LANDMARK}</span><span class="att-name"></span>`;
  b.querySelector('.att-name')!.textContent = p.name; // names come from the data: text, never HTML
  b.onclick = e => { e.stopPropagation(); onPick(p); };
  return b;
}

/** A subway pin: the station name as a button. */
export function stationPin(st: SubwayStation, nearest: boolean, onPick: (name: string) => void, t: Tr, lang: Lang): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `sub-pin${nearest ? ' near' : ''}`;
  b.textContent = stationShort(st.name, lang);
  b.setAttribute('aria-label', t('bus.map.pinLabel', { name: stationLabel(st.name, lang) }));
  b.onclick = () => onPick(st.name);
  return b;
}

const escLineColor = (name: string) => Object.values(LINES).find(l => l.name === name)?.color ?? '#3ddcff';
export const escArrow = (dir: ExitEscalator['dir']) => (dir === 'both' ? '↑↓' : dir === 'up' ? '↑' : '↓');

/** An escalator exit pin on the map: line dot + exit number + direction arrow (one-way highlighted). */
export function exitPin(ex: ExitEscalator, picked: boolean, onPick: (e: ExitEscalator) => void, t: Tr): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `esc-pin${picked ? ' on' : ''}${ex.dir !== 'both' ? ' one' : ''}`;
  const dot = document.createElement('i');
  dot.className = 'esc-pin-dot';
  dot.style.background = escLineColor(ex.line);
  const no = document.createElement('span');
  no.className = 'esc-pin-no';
  no.textContent = ex.no;
  const arr = document.createElement('span');
  arr.className = 'esc-pin-arr';
  arr.textContent = escArrow(ex.dir);
  b.append(dot, no, arr);
  const dirKey = ex.dir === 'both' ? 'subway.esc.both' : ex.dir === 'up' ? 'subway.esc.upOnly' : 'subway.esc.downOnly';
  b.setAttribute('aria-label', `${t('subway.esc.exitFull', { n: ex.no })} ${t('subway.esc.title')} ${t(dirKey)}`);
  b.onclick = e => { e.stopPropagation(); onPick(ex); };
  return b;
}

const LEVEL = 3; // street level: stop names and buildings readable
const images = new Map<string, any>(); // stop marker images, one per arrow step
const clusters = new WeakMap<object, any>(); // one clusterer per kept map

/** The 지도 tab on Kakao. onReady once the tiles are in (at once when the kept map comes back). */
export function kakaoView(kakao: any, parent: HTMLElement, onReady: () => void, t: Tr, lang: Lang): MapView {
  const { map, fresh } = keptMap(kakao, 'stops', parent, START, LEVEL);
  if (!clusters.has(map)) clusters.set(map, new kakao.maps.MarkerClusterer({ map, averageCenter: true, minLevel: 7 }));
  const cluster = clusters.get(map);
  const ll = (p: LatLng) => new kakao.maps.LatLng(p.lat, p.lng);
  let pins: any[] = [], me: any = null, circle: any = null, pick: any = null, trip: any[] = [], places: any[] = [], exits: any[] = [];
  const off = (xs: any[]) => { xs.forEach(o => o.setMap(null)); return [] as any[]; };
  const pt = ([lng, lat]: [number, number]) => new kakao.maps.LatLng(lat, lng);
  const placesShown = () => places.forEach(o => o.setVisible(map.getLevel() <= PLACE_LEVEL));
  kakao.maps.event.addListener(map, 'zoom_changed', placesShown); // the kept map outlives this view: taken off in detach
  const frameTo = (points: LatLng[]) => {
    const b = new kakao.maps.LatLngBounds(), pad = tripPad(parent);
    points.forEach(p => b.extend(ll(p)));
    map.setBounds(b, pad.top, pad.right, pad.bottom, pad.left);
  };
  if (fresh) {
    const once = () => { kakao.maps.event.removeListener(map, 'tilesloaded', once); onReady(); };
    kakao.maps.event.addListener(map, 'tilesloaded', once);
  } else onReady();

  const image = (heading: number | null | undefined) => {
    const step = markerStep(heading), k = String(step);
    if (!images.has(k)) images.set(k, new kakao.maps.MarkerImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(stopMarkerSvg(step))}`,
      new kakao.maps.Size(MARKER_W, MARKER_H), { offset: new kakao.maps.Point(MARKER_TIP.x, MARKER_TIP.y) }));
    return images.get(k);
  };
  const clearPins = () => { pins.forEach(p => p.setMap(null)); pins = []; };

  return {
    showStops(stops, onPick) {
      clearPins();
      cluster.clear();
      cluster.addMarkers(stops.map(st => {
        const mk = new kakao.maps.Marker({ position: ll(st), title: st.toward ? `${stopTitle(st)} · ${t('bus.dir', { dir: stopToward(st)! })}` : stopTitle(st), image: image(st.heading) });
        kakao.maps.event.addListener(mk, 'click', () => onPick(st));
        return mk;
      }));
    },
    showStations(list, onPick, activeName) {
      cluster.clear();
      clearPins();
      pins = list.map((st, i) => {
        const active = activeName ? st.name === activeName : i === 0;
        return new kakao.maps.CustomOverlay({ position: ll(st), content: stationPin(st, active, onPick, t, lang), map,
          yAnchor: 1.3, zIndex: active ? 3 : 2, clickable: true });
      });
    },
    showFoods(list, onPick, picked) {
      cluster.clear();
      clearPins();
      pins = list.map(f => new kakao.maps.CustomOverlay({ position: ll(f), content: foodPin(f, f.id === picked, onPick, t), map,
        yAnchor: 1.25, zIndex: f.id === picked ? 5 : 3, clickable: true }));
    },
    setMe(p) {
      me?.setMap(null);
      me = new kakao.maps.CustomOverlay({ position: ll(p), map, zIndex: 3, content: ME_HTML });
    },
    setCircle(c, r) {
      circle?.setMap(null);
      circle = c && r ? new kakao.maps.Circle({ center: ll(c), radius: r, map, strokeWeight: 1.5, strokeColor: CIRCLE.color,
        strokeOpacity: CIRCLE.line, fillColor: CIRCLE.color, fillOpacity: CIRCLE.fill }) : null;
    },
    setHighlight(p) {
      pick?.setMap(null);
      pick = p && new kakao.maps.CustomOverlay({ position: ll(p), map, yAnchor: 1, zIndex: 4, content: PICK_HTML });
    },
    center(p, close) { map.setLevel(close ? 2 : LEVEL); map.setCenter(ll(p)); },
    fit(points) {
      const b = new kakao.maps.LatLngBounds();
      points.forEach(p => b.extend(ll(p)));
      map.setBounds(b, PAD.top, PAD.right, PAD.bottom, PAD.left);
    },
    getCenter() { const c = map.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; },
    showTrip(tr) {
      trip = off(trip);
      if (!tr) return;
      cluster.clear(); clearPins(); circle?.setMap(null); circle = null;
      const bus = busColor(parent);
      for (const l of tripLines(tr)) trip.push(new kakao.maps.Polyline({ map, path: l.path.map(pt), strokeWeight: l.walk ? 4 : 6,
        strokeColor: l.walk ? WALK_COLOR : l.color ?? bus, strokeOpacity: 0.9, strokeStyle: l.walk ? 'shortdash' : 'solid' }));
      for (const r of tr.rides) for (const p of [r.path[0], r.path[r.path.length - 1]])
        trip.push(new kakao.maps.CustomOverlay({ map, position: pt(p), content: dotHtml(r.color ?? bus), zIndex: 2 }));
      trip.push(new kakao.maps.CustomOverlay({ map, position: ll(tr.to), content: DEST_HTML, zIndex: 4, yAnchor: 1 }));
      frameTo(tripPoints(tr));
      placesShown();
    },
    showPlaces(list, onPick, picked) {
      places = off(places);
      places = list.map(p => new kakao.maps.CustomOverlay({ map, position: ll(p), content: placePin(p, p.code === picked, onPick),
        zIndex: p.code === picked ? 5 : 3, clickable: true }));
      placesShown();
    },
    showExits(list, onPick, picked) {
      exits = off(exits);
      exits = list
        .filter((e): e is ExitEscalator & { lat: number; lng: number } => e.lat != null && e.lng != null)
        .map(e => new kakao.maps.CustomOverlay({ map, position: ll(e), content: exitPin(e, e.no === picked, onPick, t),
          yAnchor: 1.35, zIndex: e.no === picked ? 6 : 4, clickable: true }));
    },
    frame: frameTo,
    detach() { cluster.clear(); clearPins(); me?.setMap(null); circle?.setMap(null); pick?.setMap(null); trip = off(trip); places = off(places); exits = off(exits); kakao.maps.event.removeListener(map, 'zoom_changed', placesShown); },
  };
}
