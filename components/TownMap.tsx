'use client';
// 동네 tab map card: me, the radius, and a pin per station or stop (주황 = live reports, 초록 = posts, 회색 = nothing yet).
// Reuses the 지도 tab's Kakao map (keptMap 'stops'): Kakao bills per map made, so switching tabs makes none.
import { useEffect, useRef } from 'react';
import { keptMap } from '@/lib/kakao.ts';
import { CIRCLE, ME_HTML } from '@/lib/map-view.ts';
import type { TownPin } from '@/lib/community.ts';
import type { LatLng } from '@/lib/geo.ts';

const LEVEL: Record<number, number> = { 500: 4, 1000: 5, 2000: 6 };

function pinEl(p: TownPin, on: boolean, onPick: (key: string) => void) {
  const b = document.createElement('button');
  b.className = `tw-pin ${p.reports ? 'live' : p.posts ? 'talk' : 'none'}${on ? ' on' : ''}`;
  const n = p.reports ? `제보 ${p.reports}` : p.posts ? `${p.posts}` : '';
  b.innerHTML = `<span class="tw-ic ${p.mode}"></span>${p.mode === 'subway' || on ? `<span>${p.name.replace(/\(.*\)$/, '').replace(/</g, '')}</span>` : ''}${n ? `<b>${n}</b>` : ''}`;
  b.setAttribute('aria-label', `${p.name}${p.reports ? ` 제보 ${p.reports}` : ''}${p.posts ? ` 이야기 ${p.posts}` : ''}`);
  b.onclick = () => onPick(p.key);
  return b;
}

export default function TownMap({ kakao, at, radius, pins, picked, onPick }: {
  kakao: any; at: LatLng; radius: number; pins: TownPin[]; picked: string | null; onPick: (key: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const me = useRef<any[]>([]), dots = useRef<any[]>([]);
  const ll = (p: LatLng) => new kakao.maps.LatLng(p.lat, p.lng);

  useEffect(() => {
    map.current = keptMap(kakao, 'stops', box.current!, at, LEVEL[radius] ?? 5).map;
    return () => { [...me.current, ...dots.current].forEach(o => o.setMap(null)); me.current = []; dots.current = []; };
  }, [kakao]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // me and the radius: the map comes back to me
    const m = map.current;
    me.current.forEach(o => o.setMap(null));
    m.relayout(); // the card's size, not the 지도 tab's
    m.setLevel(LEVEL[radius] ?? 5);
    m.setCenter(ll(at));
    me.current = [
      new kakao.maps.Circle({ center: ll(at), radius, map: m, strokeWeight: 1.5, strokeColor: CIRCLE.color, strokeOpacity: CIRCLE.line,
        fillColor: CIRCLE.color, fillOpacity: CIRCLE.fill }),
      new kakao.maps.CustomOverlay({ position: ll(at), map: m, zIndex: 3, content: ME_HTML }),
    ];
  }, [kakao, at.lat, at.lng, radius]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // pins: redrawn without moving the map
    dots.current.forEach(o => o.setMap(null));
    dots.current = pins.map(p => new kakao.maps.CustomOverlay({ position: ll(p), map: map.current, yAnchor: 0.5, clickable: true,
      zIndex: p.key === picked ? 6 : p.reports ? 5 : p.posts ? 4 : 2, content: pinEl(p, p.key === picked, k => onPick(k === picked ? null : k)) }));
  }, [kakao, pins, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="tw-map-box" />;
}
