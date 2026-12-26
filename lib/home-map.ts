// The small map on top of the home (components/HomeMap.tsx): me, a dotted line to the stop picked, and the stops around. It is the 지도 tab's own
// kept map moved in: one map a visit to pay for. Drag, pinch, wheel and double tap are the map's own.
import { KAKAO_KEY, keptMap, loadKakao } from './kakao.ts';
import { keptNaverMap, loadNaver, NAVER_KEY, naverOverlay } from './naver.ts';
import type { LatLng } from './geo.ts';
import type { Lang } from './i18n/index.ts';

export type HomePin = { at: LatLng; el: HTMLElement; z: number };
export type HomeMapView = {
  /** Brings these points into view. */
  fit(see: LatLng[]): void;
  /** Where a point is on the map now, from its top left. */
  px(p: LatLng): { x: number; y: number };
  /** pins: my dot last. */
  draw(d: { me: LatLng; to: LatLng; pins: HomePin[] }): void;
  /** Moves my dot and its end of the line; the faces stay as drawn. */
  moveMe(p: LatLng): void;
  /** The place in the middle of the map. */
  center(): LatLng;
  /** How close it is: a bigger number is closer. */
  zoom(): number;
  zoomBy(steps: 1 | -1): void;
  /** Calls fn each time the map has come to rest after a move or a zoom. One at a time. */
  onRest(fn: () => void): void;
  detach(): void;
};

const LINE = '#17252b';
const PAD = { top: 48, right: 72, bottom: 40, left: 64 }; // room for a face and its name, and for the zoom buttons on the right
const NEAREST = 18; // Naver's last zoom with tiles

/** Naver, else Kakao; rejects when neither loads. */
export async function openHomeMap(el: HTMLElement, lang: Lang, alive: () => boolean): Promise<HomeMapView | null> {
  if (NAVER_KEY) {
    try { const sdk = await loadNaver(NAVER_KEY, lang); return alive() ? naverHome(sdk, el) : null; } catch { /* Kakao next */ }
  }
  if (!KAKAO_KEY) throw new Error('no map');
  const sdk = await loadKakao(KAKAO_KEY);
  return alive() ? kakaoHome(sdk, el) : null;
}

const START = { lat: 37.5547, lng: 126.9707 };

function naverHome(naver: any, parent: HTMLElement): HomeMapView {
  const { map } = keptNaverMap(naver, 'stops', parent, START, NEAREST);
  const ll = (p: LatLng) => new naver.maps.LatLng(p.lat, p.lng);
  let drawn: any[] = [], goal: any = null, rest: any = null;
  const clear = () => { drawn.forEach(o => o.setMap(null)); drawn = []; };
  return {
    fit(see) {
      const b = new naver.maps.LatLngBounds(ll(see[0]), ll(see[0]));
      see.forEach(p => b.extend(ll(p)));
      map.fitBounds(b, PAD);
      if (map.getZoom() > NEAREST) map.setZoom(NEAREST, false);
    },
    px(p) { // from the middle of the map: the offsets' own origin moves with it
      const pr = map.getProjection(), a = pr.fromCoordToOffset(ll(p)), c = pr.fromCoordToOffset(map.getCenter()), size = map.getSize();
      return { x: a.x - c.x + size.width / 2, y: a.y - c.y + size.height / 2 };
    },
    draw({ me, to, pins }) {
      clear();
      goal = ll(to);
      drawn.push(new naver.maps.Polyline({ map, path: [ll(me), goal], strokeColor: LINE, strokeWeight: 5, strokeStyle: 'shortdot', strokeLineCap: 'round' }));
      for (const p of pins) drawn.push(naverOverlay(naver, map, p.at, p.el, p.z));
    },
    moveMe(p) { drawn[0]?.setPath([ll(p), goal]); drawn.at(-1)?.setPosition(ll(p)); },
    center: () => (c => ({ lat: c.lat(), lng: c.lng() }))(map.getCenter()),
    zoom: () => map.getZoom(),
    zoomBy: n => map.setZoom(map.getZoom() + n, true),
    onRest(fn) { rest = naver.maps.Event.addListener(map, 'idle', fn); },
    detach() { clear(); if (rest) naver.maps.Event.removeListener(rest); }, // the kept map outlives this view
  };
}

function kakaoHome(kakao: any, parent: HTMLElement): HomeMapView {
  const { map } = keptMap(kakao, 'stops', parent, START, 2);
  const ll = (p: LatLng) => new kakao.maps.LatLng(p.lat, p.lng);
  let drawn: any[] = [], goal: any = null, rest: (() => void) | null = null;
  const clear = () => { drawn.forEach(o => o.setMap(null)); drawn = []; };
  return {
    fit(see) {
      const b = new kakao.maps.LatLngBounds();
      see.forEach(p => b.extend(ll(p)));
      map.setBounds(b, PAD.top, PAD.right, PAD.bottom, PAD.left);
    },
    px: p => map.getProjection().containerPointFromCoords(ll(p)),
    draw({ me, to, pins }) {
      clear();
      goal = ll(to);
      drawn.push(new kakao.maps.Polyline({ map, path: [ll(me), goal], strokeColor: LINE, strokeWeight: 5, strokeOpacity: 1, strokeStyle: 'shortdot' }));
      for (const p of pins) drawn.push(new kakao.maps.CustomOverlay({ map, position: ll(p.at), content: p.el, zIndex: p.z, yAnchor: 0.5, clickable: true }));
    },
    moveMe(p) { drawn[0]?.setPath([ll(p), goal]); drawn.at(-1)?.setPosition(ll(p)); },
    center: () => (c => ({ lat: c.getLat(), lng: c.getLng() }))(map.getCenter()),
    zoom: () => -map.getLevel(), // Kakao counts up as it goes out
    zoomBy: n => map.setLevel(map.getLevel() - n, { animate: true }),
    onRest(fn) { rest = fn; kakao.maps.event.addListener(map, 'idle', fn); },
    detach() { clear(); if (rest) kakao.maps.event.removeListener(map, 'idle', rest); },
  };
}
