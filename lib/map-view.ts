// What the 지도 tab draws, so the same screen runs on Kakao (normal) or OpenStreetMap (when Kakao fails, lib/osm-view.ts).
import { keptMap } from './kakao.ts';
import { MARKER_H, MARKER_TIP, MARKER_W, markerStep, stopMarkerSvg } from './stop-marker.ts';
import type { SubwayStation } from './subway.ts';
import type { LatLng } from './geo.ts';
import type { Lang, Tr } from './i18n/index.ts';
import { stationLabel, stationShort } from './station-names.ts';

export type MapStop = LatLng & { name: string; heading?: number | null; toward?: string | null };

export interface MapView {
  /** Bus stops (replaces the last set, hides subway pins). */
  showStops<T extends MapStop>(stops: T[], onPick: (s: T) => void): void;
  /** Subway stations, the first one marked nearest (replaces the last set, hides bus stops). */
  showStations(list: SubwayStation[], onPick: (name: string) => void): void;
  setMe(p: LatLng): void;
  setCircle(c: LatLng, r: number): void;
  setHighlight(p: LatLng | null): void;
  /** Street level at p. */
  center(p: LatLng): void;
  /** Frame these points, leaving room for the search bar and the bottom card. */
  fit(points: LatLng[]): void;
  getCenter(): LatLng;
  /** Leaving the screen: take off what this screen drew. */
  detach(): void;
}

export const START = { lat: 37.2667, lng: 127.0011 }; // 수원역 (spec: used when location is denied)
export const PAD = { top: 150, right: 60, bottom: 170, left: 60 };
export const ME_HTML = '<div style="width:16px;height:16px;border-radius:50%;background:#1f7aec;border:3px solid #fff;box-shadow:0 0 0 2px rgba(31,122,236,.35)"></div>';
export const PICK_HTML = '<div style="width:22px;height:22px;margin-bottom:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#e5484d;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>';
export const CIRCLE = { color: '#1f7aec', line: 0.6, fill: 0.06 };

/** A subway pin: the station name as a button. */
export function stationPin(st: SubwayStation, nearest: boolean, onPick: (name: string) => void, t: Tr, lang: Lang): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `sub-pin${nearest ? ' near' : ''}`;
  b.textContent = stationShort(st.name, lang);
  b.setAttribute('aria-label', t('bus.map.pinLabel', { name: stationLabel(st.name, lang) }));
  b.onclick = () => onPick(st.name);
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
  let pins: any[] = [], me: any = null, circle: any = null, pick: any = null;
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
        const mk = new kakao.maps.Marker({ position: ll(st), title: st.toward ? `${st.name} · ${t('bus.dir', { dir: st.toward })}` : st.name, image: image(st.heading) });
        kakao.maps.event.addListener(mk, 'click', () => onPick(st));
        return mk;
      }));
    },
    showStations(list, onPick) {
      cluster.clear();
      clearPins();
      pins = list.map((st, i) => new kakao.maps.CustomOverlay({ position: ll(st), content: stationPin(st, i === 0, onPick, t, lang), map,
        yAnchor: 1.3, zIndex: i === 0 ? 3 : 2, clickable: true }));
    },
    setMe(p) {
      me?.setMap(null);
      me = new kakao.maps.CustomOverlay({ position: ll(p), map, zIndex: 3, content: ME_HTML });
    },
    setCircle(c, r) {
      circle?.setMap(null);
      circle = new kakao.maps.Circle({ center: ll(c), radius: r, map, strokeWeight: 1.5, strokeColor: CIRCLE.color,
        strokeOpacity: CIRCLE.line, fillColor: CIRCLE.color, fillOpacity: CIRCLE.fill });
    },
    setHighlight(p) {
      pick?.setMap(null);
      pick = p && new kakao.maps.CustomOverlay({ position: ll(p), map, yAnchor: 1, zIndex: 4, content: PICK_HTML });
    },
    center(p) { map.setLevel(LEVEL); map.setCenter(ll(p)); },
    fit(points) {
      const b = new kakao.maps.LatLngBounds();
      points.forEach(p => b.extend(ll(p)));
      map.setBounds(b, PAD.top, PAD.right, PAD.bottom, PAD.left);
    },
    getCenter() { const c = map.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; },
    detach() { cluster.clear(); clearPins(); me?.setMap(null); circle?.setMap(null); pick?.setMap(null); },
  };
}
