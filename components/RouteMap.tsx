'use client';
// 길찾기 지도 (2026-11-27, user): one way drawn on Kakao — walking dashed, each ride in its colour through the stops it passes,
// a dot where I get on and off, me and the destination pinned. One Kakao map for every card (lib/kakao.ts keptMap: billed per map).
// A bus ride follows its road: the route's shape from /api/routes/[id]/line (CDN a day) cut to the ridden stops (lib/route-line.ts);
// no shape or no cut → straight lines between the stops. Subway and walking stay straight (no track shapes; walking routes cost a call each).
// shortcut: Kakao only, no OpenStreetMap fallback like the 지도 tab; add lib/osm-view.ts here if Kakao outages show up.
import { useEffect, useRef, useState } from 'react';
import { KAKAO_KEY, keptMap, loadKakao } from '@/lib/kakao.ts';
import { ME_HTML, PICK_HTML } from '@/lib/map-view.ts';
import { pathPoint, type Path } from '@/lib/direct-route.ts';
import { clipToLine } from '@/lib/route-line.ts';
import type { LatLng } from '@/lib/geo.ts';
import { useT } from '@/lib/i18n/client.tsx';

export type MapRide = { path: Path; color?: string; routes?: { routeId: string }[] }; // no colour: a bus
// The first route's shape only: every route between the same two stops runs about the same road.
const roadOf = (r: MapRide): Promise<number[] | null> => (r.color || !r.routes?.[0] ? Promise.resolve(null)
  : fetch(`/api/routes/${r.routes[0].routeId}/line`).then(res => (res.ok ? res.json() : null)).then(d => d?.data ?? null, () => null));
const WALK = '#6b7280';

export default function RouteMap({ from, to, rides }: { from: LatLng; to: LatLng; rides: MapRide[] }) {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!KAKAO_KEY) return setError(t('bus.view.noMap'));
    let alive = true;
    const drawn: any[] = []; // the kept map outlives this card: take off what it drew
    Promise.all([loadKakao(KAKAO_KEY), Promise.all(rides.map(roadOf))]).then(([kakao, roads]) => {
      if (!alive || !el.current) return;
      const ll = ([lng, lat]: [number, number]) => new kakao.maps.LatLng(lat, lng);
      const map = keptMap(kakao, 'trip', el.current, from, 5).map;
      const bus = getComputedStyle(el.current).getPropertyValue('--c-bus').trim() || '#16a34a';
      const line = (path: Path, color: string, walk: boolean) => drawn.push(new kakao.maps.Polyline({ map, path: path.map(ll),
        strokeWeight: walk ? 4 : 6, strokeColor: color, strokeOpacity: 0.9, strokeStyle: walk ? 'shortdash' : 'solid' }));
      const pin = (p: [number, number], content: string, zIndex: number, yAnchor = 0.5) =>
        drawn.push(new kakao.maps.CustomOverlay({ map, position: ll(p), content, zIndex, yAnchor }));
      const start = pathPoint(from), end = pathPoint(to);
      let at = start;
      for (const [i, r] of rides.entries()) {
        const road = roads[i];
        line([at, r.path[0]], WALK, true);
        line((road && clipToLine(road, r.path)) || r.path, r.color ?? bus, false);
        at = r.path[r.path.length - 1];
      }
      line([at, end], WALK, true);
      for (const r of rides) for (const p of [r.path[0], r.path[r.path.length - 1]]) pin(p, `<div class="rp-dot" style="border-color:${r.color ?? bus}"></div>`, 2);
      pin(start, ME_HTML, 3);
      pin(end, PICK_HTML, 4, 1);
      const bounds = new kakao.maps.LatLngBounds();
      for (const p of [start, end, ...rides.flatMap(r => r.path)]) bounds.extend(ll(p));
      map.setBounds(bounds, 40, 30, 30, 30);
      setReady(true);
    }, () => alive && setError(t('bus.view.mapFail')));
    return () => { alive = false; drawn.forEach(o => o.setMap(null)); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- drawn once per opening: the way doesn't change while it's open

  return (
    <div className="rp-map">
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {!ready && !error && <div className="map-loading"><span className="spinner" /></div>}
      {error && <p className="error" style={{ position: 'absolute', inset: 16 }}>{error}</p>}
    </div>
  );
}
