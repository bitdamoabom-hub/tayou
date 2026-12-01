// The 지도 tab on Naver Cloud Platform Web Dynamic Map (ko / en / ja / zh): implements the same MapView as Kakao and OSM.
import { keptNaverMap, naverOverlay } from './naver.ts';
import { MARKER_H, MARKER_TIP, MARKER_W, markerStep, stopMarkerSvg } from './stop-marker.ts';
import {
  CIRCLE,
  DEST_HTML,
  ME_HTML,
  PAD,
  PICK_HTML,
  PLACE_ZOOM,
  START,
  WALK_COLOR,
  busColor,
  dotHtml,
  exitPin,
  foodPin,
  placePin,
  stationPin,
  tripPad,
  tripPoints,
  type MapStop,
  type MapView,
} from './map-view.ts';
import { tripLines } from './route-line.ts';
import { stopTitle, stopToward } from './stop-names-client.ts';
import type { ExitEscalator } from './escalators.ts';
import type { LatLng } from './geo.ts';
import type { Lang, Tr } from './i18n/index.ts';

const ZOOM = 16;       // street level (~Kakao level 3)
const ZOOM_CLOSE = 18; // exit-level zoom (~Kakao level 2)
const CLUSTER_MAX_ZOOM = 14;
const MAX_FIT_ZOOM = 18;

const stopSvgCache = new Map<string, string>();
const stopImgUrl = (heading: number | null | undefined) => {
  const step = markerStep(heading), k = String(step);
  if (!stopSvgCache.has(k)) stopSvgCache.set(k, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stopMarkerSvg(step))}`);
  return stopSvgCache.get(k)!;
};

/** The 지도 tab on Naver Maps (ko/en/ja/zh). onReady fires once tiles are painted. */
export function naverView(naver: any, parent: HTMLElement, onReady: () => void, t: Tr, lang: Lang): MapView {
  const { map, fresh } = keptNaverMap(naver, 'stops', parent, START, ZOOM);
  const ll = (p: LatLng) => new naver.maps.LatLng(p.lat, p.lng);
  const pt = ([lng, lat]: [number, number]) => new naver.maps.LatLng(lat, lng);
  const off = (xs: any[]) => { xs.forEach(o => o.setMap(null)); return [] as any[]; };

  let stopItems: MapStop[] = [];
  let onStopPick: (s: any) => void = () => {};
  let stopMarkers: any[] = [];
  let pins: any[] = [];
  let me: any = null;
  let circle: any = null;
  let pick: any = null;
  let trip: any[] = [];
  let places: any[] = [];
  let exits: any[] = [];

  const placesShown = () => {
    const show = map.getZoom() >= Math.floor(PLACE_ZOOM);
    places.forEach(o => o.setVisible(show));
  };

  /** Redraw bus stops as individual directional markers when zoomed in, or clean grid clusters when zoomed out. */
  const drawStops = () => {
    stopMarkers = off(stopMarkers);
    if (!stopItems.length) return;
    const z = map.getZoom();
    if (z <= CLUSTER_MAX_ZOOM && stopItems.length > 20) {
      // Grid cell size shrinks as zoom increases
      const cell = 0.0025 * Math.pow(2, CLUSTER_MAX_ZOOM - z);
      const buckets = new Map<string, MapStop[]>();
      for (const s of stopItems) {
        const k = `${Math.floor(s.lat / cell)}:${Math.floor(s.lng / cell)}`;
        const arr = buckets.get(k);
        if (arr) arr.push(s); else buckets.set(k, [s]);
      }
      for (const group of buckets.values()) {
        if (group.length === 1) {
          const st = group[0];
          const mk = new naver.maps.Marker({
            map,
            position: ll(st),
            title: st.toward ? `${stopTitle(st)} · ${t('bus.dir', { dir: stopToward(st)! })}` : stopTitle(st),
            icon: { url: stopImgUrl(st.heading), size: new naver.maps.Size(MARKER_W, MARKER_H), anchor: new naver.maps.Point(MARKER_TIP.x, MARKER_TIP.y) },
            zIndex: 2,
          });
          naver.maps.Event.addListener(mk, 'click', () => onStopPick(st));
          stopMarkers.push(mk);
        } else {
          const lat = group.reduce((a, s) => a + s.lat, 0) / group.length;
          const lng = group.reduce((a, s) => a + s.lng, 0) / group.length;
          const sz = group.length >= 100 ? 44 : group.length >= 20 ? 36 : 28;
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = String(group.length);
          b.style.cssText = `width:${sz}px;height:${sz}px;border-radius:50%;border:2px solid #0b0c0f;background:#3ddcff;color:#0b0c0f;font:700 12px/1 sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer;display:grid;place-items:center;`;
          b.onclick = e => { e.stopPropagation(); map.setCenter(new naver.maps.LatLng(lat, lng)); map.setZoom(Math.min(ZOOM, z + 2)); };
          stopMarkers.push(naverOverlay(naver, map, { lat, lng }, b, 3, 0.5));
        }
      }
      return;
    }

    stopMarkers = stopItems.map(st => {
      const mk = new naver.maps.Marker({
        map,
        position: ll(st),
        title: st.toward ? `${stopTitle(st)} · ${t('bus.dir', { dir: stopToward(st)! })}` : stopTitle(st),
        icon: { url: stopImgUrl(st.heading), size: new naver.maps.Size(MARKER_W, MARKER_H), anchor: new naver.maps.Point(MARKER_TIP.x, MARKER_TIP.y) },
        zIndex: 2,
      });
      naver.maps.Event.addListener(mk, 'click', () => onStopPick(st));
      return mk;
    });
  };

  let lastClustered = map.getZoom() <= CLUSTER_MAX_ZOOM;
  const onZoom = () => {
    placesShown();
    const clustered = map.getZoom() <= CLUSTER_MAX_ZOOM;
    if (stopItems.length && (clustered || clustered !== lastClustered)) {
      lastClustered = clustered;
      drawStops();
    }
  };
  const zoomListener = naver.maps.Event.addListener(map, 'zoom_changed', onZoom);

  const fitWithPad = (points: LatLng[], pad: { top: number; right: number; bottom: number; left: number }) => {
    if (!points.length) return;
    if (points.length === 1) { map.setCenter(ll(points[0])); map.setZoom(ZOOM_CLOSE, false); return; }
    const b = new naver.maps.LatLngBounds(ll(points[0]), ll(points[0]));
    for (let i = 1; i < points.length; i++) b.extend(ll(points[i]));
    map.fitBounds(b, pad);
    if (map.getZoom() > MAX_FIT_ZOOM) map.setZoom(MAX_FIT_ZOOM, false);
  };
  const frameTo = (points: LatLng[]) => fitWithPad(points, tripPad(parent));

  if (fresh) {
    const l = naver.maps.Event.addListener(map, 'idle', () => { naver.maps.Event.removeListener(l); onReady(); });
    // Safety fallback in case idle already fired synchronously
    setTimeout(onReady, 600);
  } else {
    onReady();
  }

  return {
    showStops(stops, onPick) {
      pins = off(pins);
      stopItems = stops;
      onStopPick = onPick;
      lastClustered = map.getZoom() <= CLUSTER_MAX_ZOOM;
      drawStops();
    },
    showStations(list, onPick, activeName) {
      stopItems = [];
      stopMarkers = off(stopMarkers);
      pins = off(pins);
      pins = list.map((st, i) => {
        const active = activeName ? st.name === activeName : i === 0;
        const el = stationPin(st, active, onPick, t, lang);
        const orig = el.onclick;
        el.onclick = e => { e.stopPropagation(); orig?.call(el, e); };
        return naverOverlay(naver, map, st, el, active ? 3 : 2, 1.3);
      });
    },
    showFoods(list, onPick, picked) {
      stopItems = [];
      stopMarkers = off(stopMarkers);
      pins = off(pins);
      pins = list.map(f => naverOverlay(naver, map, f, foodPin(f, f.id === picked, onPick, t), f.id === picked ? 5 : 3, 1.25));
    },
    setMe(p) {
      me?.setMap(null);
      me = naverOverlay(naver, map, p, ME_HTML, 3, 0.5);
    },
    setCircle(c, r) {
      circle?.setMap(null);
      circle = c && r ? new naver.maps.Circle({
        map,
        center: ll(c),
        radius: r,
        strokeWeight: 1.5,
        strokeColor: CIRCLE.color,
        strokeOpacity: CIRCLE.line,
        fillColor: CIRCLE.color,
        fillOpacity: CIRCLE.fill,
      }) : null;
    },
    setHighlight(p) {
      pick?.setMap(null);
      pick = p ? naverOverlay(naver, map, p, PICK_HTML, 4, 1) : null;
    },
    center(p, close) {
      map.setZoom(close ? ZOOM_CLOSE : ZOOM, false);
      map.setCenter(ll(p));
    },
    fit(points) {
      fitWithPad(points, PAD);
    },
    getCenter() {
      const c = map.getCenter();
      return { lat: c.lat(), lng: c.lng() };
    },
    showTrip(tr) {
      trip = off(trip);
      if (!tr) return;
      stopItems = [];
      stopMarkers = off(stopMarkers);
      pins = off(pins);
      circle?.setMap(null);
      circle = null;
      const bus = busColor(parent);
      for (const l of tripLines(tr)) {
        trip.push(new naver.maps.Polyline({
          map,
          path: l.path.map(pt),
          strokeWeight: l.walk ? 4 : 6,
          strokeColor: l.walk ? WALK_COLOR : l.color ?? bus,
          strokeOpacity: 0.9,
          strokeStyle: l.walk ? 'shortdash' : 'solid',
        }));
      }
      for (const r of tr.rides) {
        for (const p of [r.path[0], r.path[r.path.length - 1]]) {
          trip.push(naverOverlay(naver, map, { lng: p[0], lat: p[1] }, dotHtml(r.color ?? bus), 2, 0.5));
        }
      }
      trip.push(naverOverlay(naver, map, tr.to, DEST_HTML, 4, 1));
      frameTo(tripPoints(tr));
      placesShown();
    },
    showPlaces(list, onPick, picked) {
      places = off(places);
      places = list.map(p => naverOverlay(naver, map, p, placePin(p, p.code === picked, onPick), p.code === picked ? 5 : 3, 0.5));
      placesShown();
    },
    showExits(list, onPick, picked) {
      exits = off(exits);
      exits = list
        .filter((e): e is ExitEscalator & { lat: number; lng: number } => e.lat != null && e.lng != null)
        .map(e => naverOverlay(naver, map, e, exitPin(e, e.no === picked, onPick, t), e.no === picked ? 6 : 4, 1.35));
    },
    frame: frameTo,
    detach() {
      stopItems = [];
      stopMarkers = off(stopMarkers);
      pins = off(pins);
      me?.setMap(null);
      circle?.setMap(null);
      pick?.setMap(null);
      trip = off(trip);
      places = off(places);
      exits = off(exits);
      naver.maps.Event.removeListener(zoomListener);
    },
  };
}
