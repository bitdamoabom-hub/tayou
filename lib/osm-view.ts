// The 지도 tab on OpenStreetMap (MapLibre + OpenFreeMap's free dark tiles): used only when Kakao can't load (quota, outage),
// so MapLibre (~1MB) is downloaded only then. Same MapView as Kakao (lib/map-view.ts).
// shortcut: OpenFreeMap is a free public tile host with no SLA and planet-wide OSM data; for regular use, self-host a
// Korea extract without military sites (osm.kr) on R2.
import { CIRCLE, DEST_HTML, ME_HTML, PAD, PICK_HTML, PLACE_ZOOM, START, WALK_COLOR, busColor, dotHtml, exitPin, foodPin, placePin, stationPin, tripPad, tripPoints, type MapView, type MapStop } from './map-view.ts';
import type { ExitEscalator } from './escalators.ts';
import { tripLines } from './route-line.ts';
import { stopTitle, stopToward } from './stop-names-client.ts';
import type { Lang, Tr } from './i18n/index.ts';
import type { LatLng } from './geo.ts';

const STYLE = 'https://tiles.openfreemap.org/styles/dark';
const ZOOM = 16;
const LOAD_MS = 10_000;

/** A ~64-sided polygon for a circle of r metres. */
export function circleRing(c: LatLng, r: number, n = 64): [number, number][] {
  const dLat = r / 111_320, dLng = r / (111_320 * Math.cos((c.lat * Math.PI) / 180));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [c.lng + dLng * Math.cos(a), c.lat + dLat * Math.sin(a)];
  });
}

/** Rejects if the map can't load (no WebGL, tiles down): the screen then shows a list instead. */
export async function osmView(parent: HTMLElement, t: Tr, lang: Lang): Promise<MapView> {
  const [ml] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
  // Bundling breaks the worker's default URL (next to maplibre's own file): serve the copy `npm run map-worker` puts in public/.
  ml.setWorkerUrl(`/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;inset:0';
  parent.appendChild(box);
  let map: InstanceType<typeof ml.Map> | undefined;
  try {
    map = new ml.Map({ container: box, style: STYLE, center: [START.lng, START.lat], zoom: ZOOM, attributionControl: { compact: true } });
    await new Promise<void>((ok, fail) => {
      const t = setTimeout(() => fail(new Error('osm timeout')), LOAD_MS);
      map!.once('load', () => { clearTimeout(t); ok(); });
    });
  } catch (e) { map?.remove(); box.remove(); throw e; }

  // Match the screen's language (ko/en/ja/zh), falling back to Korean/local name.
  const nameKey = `name:${lang}`;
  for (const l of map.getStyle().layers) {
    if (l.type === 'symbol' && l.layout?.['text-field']) map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', nameKey], ['get', 'name:ko'], ['get', 'name:nonlatin'], ['get', 'name']]);
  }
  const font = ['Noto Sans Regular'];
  map.addSource('area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': CIRCLE.color, 'fill-opacity': CIRCLE.fill } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': CIRCLE.color, 'line-opacity': CIRCLE.line, 'line-width': 1.5 } });
  map.addSource('stops', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterMaxZoom: 14, clusterRadius: 40 });
  map.addLayer({ id: 'stop-groups', type: 'circle', source: 'stops', filter: ['has', 'point_count'],
    paint: { 'circle-color': '#3ddcff', 'circle-opacity': 0.85, 'circle-radius': ['step', ['get', 'point_count'], 14, 20, 18, 100, 24] } });
  map.addLayer({ id: 'stop-group-n', type: 'symbol', source: 'stops', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': 12 }, paint: { 'text-color': '#0b0c0f' } });
  map.addLayer({ id: 'stop', type: 'circle', source: 'stops', filter: ['!', ['has', 'point_count']],
    paint: { 'circle-color': '#3ddcff', 'circle-radius': 7, 'circle-stroke-color': '#0b0c0f', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'stop-name', type: 'symbol', source: 'stops', filter: ['!', ['has', 'point_count']], minzoom: 16,
    layout: { 'text-field': ['get', 'label'], 'text-font': font, 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top' },
    paint: { 'text-color': '#e6e8eb', 'text-halo-color': '#0b0c0f', 'text-halo-width': 1.2 } });

  map.addSource('trip', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'trip-walk', type: 'line', source: 'trip', filter: ['==', ['get', 'walk'], true], layout: { 'line-cap': 'round' },
    paint: { 'line-color': WALK_COLOR, 'line-width': 4, 'line-dasharray': [1.5, 1.5] } });
  map.addLayer({ id: 'trip-ride', type: 'line', source: 'trip', filter: ['==', ['get', 'walk'], false], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 6 } });

  const geo = (f: object[]) => ({ type: 'FeatureCollection' as const, features: f as any[] });
  const set = (id: string, f: object[]) => (map.getSource(id) as any).setData(geo(f));
  let stops: MapStop[] = [], onStop: (s: any) => void = () => {};
  let pins: InstanceType<typeof ml.Marker>[] = [], me: InstanceType<typeof ml.Marker> | null = null, pick: InstanceType<typeof ml.Marker> | null = null;
  const html = (h: string) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild as HTMLElement; };
  const clearPins = () => { pins.forEach(p => p.remove()); pins = []; };
  let tripPins: InstanceType<typeof ml.Marker>[] = [], placePins: InstanceType<typeof ml.Marker>[] = [], exitPins: InstanceType<typeof ml.Marker>[] = [];
  const drop = (xs: InstanceType<typeof ml.Marker>[]) => { xs.forEach(m => m.remove()); return [] as InstanceType<typeof ml.Marker>[]; };
  const placesShown = () => placePins.forEach(m => { m.getElement().style.visibility = map.getZoom() >= PLACE_ZOOM ? '' : 'hidden'; });
  map.on('zoom', placesShown);
  const frameTo = (points: LatLng[]) => {
    const b = new ml.LngLatBounds();
    points.forEach(p => b.extend([p.lng, p.lat]));
    map.fitBounds(b, { padding: tripPad(parent), maxZoom: ZOOM, duration: 0 });
  };

  map.on('click', 'stop', e => { const i = e.features?.[0]?.properties?.i; if (i !== undefined) onStop(stops[i]); });
  map.on('click', 'stop-groups', e => map.easeTo({ center: (e.features![0].geometry as any).coordinates, zoom: map.getZoom() + 2 }));
  for (const l of ['stop', 'stop-groups']) {
    map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
  }

  return {
    showStops(list, onPick) {
      clearPins();
      stops = list; onStop = onPick;
      set('stops', list.map((s, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { i, label: s.toward ? `${stopTitle(s)}\n${t('bus.dir', { dir: stopToward(s)! })}` : stopTitle(s) } })));
    },
    showStations(list, onPick, activeName) {
      set('stops', []);
      clearPins();
      pins = list.map((st, i) => {
        const active = activeName ? st.name === activeName : i === 0;
        return new ml.Marker({ element: stationPin(st, active, onPick, t, lang), anchor: 'bottom', offset: [0, -6] })
          .setLngLat([st.lng, st.lat]).addTo(map);
      });
    },
    showFoods(list, onPick, picked) {
      set('stops', []);
      clearPins();
      pins = list.map(f => new ml.Marker({ element: foodPin(f, f.id === picked, onPick, t), anchor: 'bottom', offset: [0, -4] })
        .setLngLat([f.lng, f.lat]).addTo(map));
    },
    setMe(p) { me?.remove(); me = new ml.Marker({ element: html(ME_HTML) }).setLngLat([p.lng, p.lat]).addTo(map); },
    setCircle(c, r) { set('area', c && r ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circleRing(c, r)] }, properties: {} }] : []); },
    setHighlight(p) { pick?.remove(); pick = p && new ml.Marker({ element: html(PICK_HTML), anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map); },
    center(p, close) { map.jumpTo({ center: [p.lng, p.lat], zoom: close ? ZOOM + 1 : ZOOM }); },
    fit(points) {
      const b = new ml.LngLatBounds();
      points.forEach(p => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: PAD, maxZoom: ZOOM, duration: 0 });
    },
    getCenter() { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    showTrip(tr) {
      tripPins = drop(tripPins);
      set('trip', []);
      if (!tr) return;
      set('stops', []); set('area', []); clearPins();
      const bus = busColor(parent);
      set('trip', tripLines(tr).map(l => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.path },
        properties: { walk: l.walk, color: l.walk ? WALK_COLOR : l.color ?? bus } })));
      for (const r of tr.rides) for (const p of [r.path[0], r.path[r.path.length - 1]])
        tripPins.push(new ml.Marker({ element: html(dotHtml(r.color ?? bus)) }).setLngLat(p).addTo(map));
      tripPins.push(new ml.Marker({ element: html(DEST_HTML), anchor: 'bottom' }).setLngLat([tr.to.lng, tr.to.lat]).addTo(map));
      frameTo(tripPoints(tr));
      placesShown();
    },
    showPlaces(list, onPick, picked) {
      placePins = drop(placePins);
      placePins = list.map(p => new ml.Marker({ element: placePin(p, p.code === picked, onPick) }).setLngLat([p.lng, p.lat]).addTo(map));
      placesShown();
    },
    showExits(list, onPick, picked) {
      exitPins = drop(exitPins);
      exitPins = list
        .filter((e): e is ExitEscalator & { lat: number; lng: number } => e.lat != null && e.lng != null)
        .map(e => new ml.Marker({ element: exitPin(e, e.no === picked, onPick, t), anchor: 'bottom', offset: [0, -6] }).setLngLat([e.lng, e.lat]).addTo(map));
    },
    frame: frameTo,
    detach() { exitPins = drop(exitPins); map.remove(); box.remove(); },
  };
}
