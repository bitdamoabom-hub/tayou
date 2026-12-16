'use client';
// WebGL 3D Navigation View (MapLibre GL): 58° tilted driving perspective, 3D extruded buildings,
// compass-coupled bearing rotation, 3D navigation puck with radar heading cone, and animated glowing route.
import { useEffect, useRef, useState } from 'react';
import type { LatLng } from '@/lib/geo.ts';
import type { Lang } from '@/lib/i18n/index.ts';
import { busColor, DEST_HTML, dotHtml } from '@/lib/map-view.ts';
import { navBearing, shortestAngleDelta } from '@/lib/nav-math.ts';
import { fetchRoad, tripLines, type MapTrip } from '@/lib/route-line.ts';
import { sceneAt } from '@/lib/sky-scene.ts';
import type { GuideStep } from '@/lib/trip-guide.ts';
import type { TripOption } from '@/lib/trip-options.ts';

const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark';
const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty';
const LOAD_TIMEOUT_MS = 8500;
const PITCH_WALK = 58;
const PITCH_RIDE = 46;
const ZOOM_WALK = 17.3;

const WALK_GLOW = '#3ddcff';
const DASH_FRAMES: number[][] = [
  [0, 3, 2],
  [0.5, 3, 1.5],
  [1, 3, 1],
  [1.5, 3, 0.5],
  [2, 3, 0],
  [0, 0.5, 2, 2.5],
  [0, 1, 2, 2],
  [0, 1.5, 2, 1.5],
  [0, 2, 2, 1],
  [0, 2.5, 2, 0.5],
];

type Props = {
  o: TripOption;
  from: LatLng;
  to: LatLng;
  steps: GuideStep[];
  stepIndex: number;
  pos: LatLng | null;
  heading: number | null;
  follow: boolean;
  lang: Lang;
  onUserDrag?: () => void;
  onUnavailable?: () => void;
};

const elFromHtml = (h: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = h;
  return d.firstElementChild as HTMLElement;
};

const PUCK_HTML = `<div class="nav3d-puck" aria-hidden="true">
  <span class="nav3d-puck-cone"></span>
  <span class="nav3d-puck-ring"></span>
  <span class="nav3d-puck-core">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4.5 20.3l.7.7L12 18l6.8 3 .7-.7L12 2z"/></svg>
  </span>
</div>`;

const BEACON_HTML = `<div class="nav3d-beacon" aria-hidden="true"><span class="nav3d-beacon-ring"></span><span class="nav3d-beacon-dot"></span></div>`;

export default function Nav3DMap({
  o, from, to, steps, stepIndex, pos, heading, follow, lang, onUserDrag, onUnavailable,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const mlRef = useRef<any>(null);
  const puckRef = useRef<any>(null);
  const beaconRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const lastCamRef = useRef<{ bearing: number; at: number; lat: number; lng: number }>({ bearing: 0, at: 0, lat: 0, lng: 0 });
  const dragCb = useRef(onUserDrag);
  dragCb.current = onUserDrag;
  const unavailCb = useRef(onUnavailable);
  unavailCb.current = onUnavailable;

  // Determine active step anchor & travel bearing
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const stepStart = (): LatLng => {
    if (pos) return pos;
    if (step.kind === 'walk') return step.next === null ? o.rides[o.rides.length - 1].off : step.next === 0 ? from : o.rides[step.next - 1].off;
    if (step.kind === 'board') { const p = o.rides[step.ride].path[0]; return { lng: p[0], lat: p[1] }; }
    if (step.kind === 'ride') { const p = o.rides[step.ride].path[0]; return { lng: p[0], lat: p[1] }; }
    return to;
  };
  const stepTarget = (): LatLng => {
    if (step.kind === 'walk') return step.to;
    if (step.kind === 'board') return o.rides[step.ride].off;
    if (step.kind === 'ride') return step.off;
    return to;
  };
  const anchor = stepStart();
  const target = stepTarget();
  const travelBearing = navBearing(anchor, target);

  // Initialize MapLibre 3D instance once while Nav3DMap is mounted
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let alive = true;
    let map: any = null;
    let raf = 0;
    let markers: any[] = [];

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const dark = document.documentElement.dataset.theme !== 'light' || sceneAt(new Date()) === 'night';
    const styleUrl = dark ? STYLE_DARK : STYLE_LIGHT;

    (async () => {
      try {
        const [ml] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
        if (!alive) return;
        mlRef.current = ml;
        ml.setWorkerUrl(`/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);

        map = new ml.Map({
          container,
          style: styleUrl,
          center: [anchor.lng, anchor.lat],
          zoom: 15.6,
          pitch: 0,
          bearing: 0,
          maxPitch: 68,
          attributionControl: { compact: true },
        });
        mapRef.current = map;

        await new Promise<void>((ok, fail) => {
          const timer = setTimeout(() => fail(new Error('3d timeout')), LOAD_TIMEOUT_MS);
          map.once('load', () => { clearTimeout(timer); ok(); });
          map.once('error', () => { /* tile hiccups happen; rely on load/timeout */ });
        });
        if (!alive) { map.remove(); return; }

        // Localize map labels to the active language
        const nameKey = `name:${lang}`;
        const style = map.getStyle();
        let firstLabelId: string | undefined;
        for (const l of style.layers ?? []) {
          if (l.type === 'symbol' && l.layout?.['text-field']) {
            if (!firstLabelId) firstLabelId = l.id;
            try {
              map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', nameKey], ['get', 'name:ko'], ['get', 'name:nonlatin'], ['get', 'name']]);
            } catch { /* ignore immutable layers */ }
          }
        }

        // Add 3D extruded buildings if style doesn't already provide a fill-extrusion layer
        const has3d = (style.layers ?? []).some((l: any) => l.type === 'fill-extrusion');
        const vecSrc = Object.entries(style.sources ?? {}).find(([, s]: any) => s.type === 'vector')?.[0];
        if (!has3d && vecSrc) {
          try {
            map.addLayer({
              id: 'nav-3d-buildings',
              source: vecSrc,
              'source-layer': 'building',
              type: 'fill-extrusion',
              minzoom: 14.5,
              paint: {
                'fill-extrusion-color': dark
                  ? ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, '#162238', 30, '#223656', 80, '#2d4b78']
                  : ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, '#dce3ee', 30, '#cbd5e4', 80, '#b8c7dc'],
                'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.2, ['coalesce', ['get', 'render_height'], 14]],
                'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
                'fill-extrusion-opacity': dark ? 0.78 : 0.72,
              },
            }, firstLabelId);
          } catch { /* source may not have building layer */ }
        }

        // Route sources & glowing layers
        map.addSource('nav-trip', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'nav-ride-glow',
          type: 'line',
          source: 'nav-trip',
          filter: ['==', ['get', 'walk'], false],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['get', 'color'], 'line-width': 14, 'line-opacity': 0.28, 'line-blur': 4 },
        });
        map.addLayer({
          id: 'nav-ride-line',
          type: 'line',
          source: 'nav-trip',
          filter: ['==', ['get', 'walk'], false],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': ['get', 'color'], 'line-width': 6 },
        });
        map.addLayer({
          id: 'nav-walk-glow',
          type: 'line',
          source: 'nav-trip',
          filter: ['==', ['get', 'walk'], true],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': WALK_GLOW, 'line-width': 11, 'line-opacity': 0.22, 'line-blur': 3 },
        });
        map.addLayer({
          id: 'nav-walk-flow',
          type: 'line',
          source: 'nav-trip',
          filter: ['==', ['get', 'walk'], true],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': WALK_GLOW, 'line-width': 4.5, 'line-dasharray': DASH_FRAMES[0] },
        });

        // Draw trip lines (straight immediately, road-snapped when fetched)
        const busC = busColor(container);
        const drawLines = (roads: (number[] | null)[]) => {
          if (!alive) return;
          const tr: MapTrip = { from, to, rides: o.rides, roads };
          const feats = tripLines(tr).map(l => ({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: l.path },
            properties: { walk: l.walk, color: l.walk ? WALK_GLOW : l.color ?? busC },
          }));
          (map.getSource('nav-trip') as any)?.setData({ type: 'FeatureCollection', features: feats });
        };
        drawLines(o.rides.map(() => null));
        if (o.rides.some(r => !('color' in r && r.color))) {
          Promise.all(o.rides.map(fetchRoad)).then(roads => drawLines(roads));
        }

        // Boarding / alighting dots + destination pin
        for (const r of o.rides) {
          for (const p of [r.path[0], r.path[r.path.length - 1]]) {
            markers.push(new ml.Marker({ element: elFromHtml(dotHtml(r.color ?? busC)) }).setLngLat(p).addTo(map));
          }
        }
        markers.push(new ml.Marker({ element: elFromHtml(DEST_HTML), anchor: 'bottom' }).setLngLat([to.lng, to.lat]).addTo(map));

        // 3D Navigation Puck (user position) + Target Beacon
        puckRef.current = new ml.Marker({ element: elFromHtml(PUCK_HTML), rotationAlignment: 'map', pitchAlignment: 'map' })
          .setLngLat([anchor.lng, anchor.lat]).addTo(map);
        beaconRef.current = new ml.Marker({ element: elFromHtml(BEACON_HTML), pitchAlignment: 'map' })
          .setLngLat([target.lng, target.lat]).addTo(map);

        map.on('dragstart', () => dragCb.current?.());

        // Animated marching dash along walking paths (GPU-light, paused when hidden or reduced-motion)
        if (!reduced) {
          let frame = 0, lastTick = 0;
          const animate = (ts: number) => {
            if (!alive) return;
            if (!document.hidden && ts - lastTick > 90) {
              lastTick = ts;
              frame = (frame + 1) % DASH_FRAMES.length;
              try { map.setPaintProperty('nav-walk-flow', 'line-dasharray', DASH_FRAMES[frame]); } catch { /* removed */ }
            }
            raf = requestAnimationFrame(animate);
          };
          raf = requestAnimationFrame(animate);
        }

        setReady(true);

        // Cinematic 2D → 3D tilt entry!
        map.easeTo({
          center: [anchor.lng, anchor.lat],
          zoom: ZOOM_WALK,
          pitch: reduced ? 35 : PITCH_WALK,
          bearing: follow ? (heading ?? travelBearing) : 0,
          padding: { top: 150, bottom: 250, left: 32, right: 32 },
          duration: reduced ? 0 : 750,
        });
      } catch {
        if (alive) unavailCb.current?.();
      }
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      markers.forEach(m => m.remove());
      puckRef.current?.remove();
      beaconRef.current?.remove();
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
    // Rebuild only when trip or language changes
  }, [o.key, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // Step transition camera choreography & target beacon update
  useEffect(() => {
    const map = mapRef.current, ml = mlRef.current;
    if (!ready || !map || !ml) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const pad = { top: 155, bottom: 260, left: 36, right: 36 };

    beaconRef.current?.setLngLat([target.lng, target.lat]);

    if (step.kind === 'ride') {
      const b = new ml.LngLatBounds();
      for (const [lng, lat] of o.rides[step.ride].path) b.extend([lng, lat]);
      const p0 = o.rides[step.ride].path[0], p1 = o.rides[step.ride].path.at(-1)!;
      const bBear = navBearing({ lng: p0[0], lat: p0[1] }, { lng: p1[0], lat: p1[1] });
      map.fitBounds(b, {
        padding: pad,
        pitch: reduced ? 30 : PITCH_RIDE,
        bearing: follow ? bBear : 0,
        maxZoom: 16.4,
        duration: reduced ? 0 : 700,
      });
    } else if (step.kind === 'end') {
      map.easeTo({
        center: [to.lng, to.lat],
        zoom: 17.6,
        pitch: reduced ? 30 : 54,
        bearing: (map.getBearing() + (reduced ? 0 : 45)) % 360,
        padding: pad,
        duration: reduced ? 0 : 1400,
      });
    } else {
      const bBear = follow ? (heading ?? travelBearing) : 0;
      map.easeTo({
        center: [anchor.lng, anchor.lat],
        zoom: ZOOM_WALK,
        pitch: reduced ? 35 : PITCH_WALK,
        bearing: bBear,
        padding: pad,
        duration: reduced ? 0 : 620,
      });
    }
    lastCamRef.current = { bearing: follow ? (heading ?? travelBearing) : 0, at: Date.now(), lat: anchor.lat, lng: anchor.lng };
  }, [ready, stepIndex, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Smooth live GPS puck & compass heading updates
  useEffect(() => {
    const map = mapRef.current, puck = puckRef.current;
    if (!ready || !map || !puck) return;
    const pt = pos ?? anchor;
    puck.setLngLat([pt.lng, pt.lat]);
    const rot = heading ?? travelBearing;
    puck.setRotation(rot);

    if (!follow || step.kind === 'ride' || step.kind === 'end') return;
    const now = Date.now(), prev = lastCamRef.current;
    const dBear = Math.abs(shortestAngleDelta(prev.bearing, rot));
    const moved = Math.abs(prev.lat - pt.lat) > 0.00004 || Math.abs(prev.lng - pt.lng) > 0.00004;
    if (now - prev.at < 260 || (!moved && dBear < 4)) return;

    lastCamRef.current = { bearing: rot, at: now, lat: pt.lat, lng: pt.lng };
    map.easeTo({
      center: [pt.lng, pt.lat],
      bearing: rot,
      duration: 320,
      easing: (x: number) => x,
    });
  }, [ready, pos?.lat, pos?.lng, heading, follow, travelBearing, step.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={host} className={`nav3d-map${ready ? ' ready' : ''}`} aria-hidden="true" />;
}
