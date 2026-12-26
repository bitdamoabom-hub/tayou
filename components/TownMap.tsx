'use client';
// 동네 tab map, filling the screen behind the "동네 한 바퀴" sheet: me, the radius, and three kinds of markers
// (spec docs/superpowers/specs/2026-11-25-town-map-sheet-design.md):
//   이야기 = a teardrop in its kind's color (posts with an exact location), 제보 = live map reports (kind colors),
//   정류장·역 = small white pills, counts in orange (교통 제보) and accent (posts), 사고·통제 = 서울시 incidents, a red circle with ⚠
//   (long closures and 기타 grey; spec 2026-11-25-seoul-citydata-design.md §3-3), 맛집 = 주인장 픽 (lib/food-picks.ts) under the 맛집 chip,
//   an orange pill with a fork and its rating, the name once picked.
// Reuses the 지도 tab's Kakao map (keptMap 'stops'): Kakao bills per map made, so switching tabs makes none.
import { useEffect, useRef } from 'react';
import { keptMap } from '@/lib/kakao.ts';
import { keptNaverMap, naverOverlay } from '@/lib/naver.ts';
import { CIRCLE, ME_HTML } from '@/lib/map-view.ts';
import { kindEmoji, kindLabel, type SpotPin, type StoryPin, type TownLayers, type TownPin } from '@/lib/community.ts';
import type { LatLng } from '@/lib/geo.ts';
import { accName, type AccPin } from '@/lib/city.ts';
import type { Tr } from '@/lib/i18n/index.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';

// Kakao zoom per radius: close in on the streets around me (1km → level 3, a 50m scale bar; the user asked 11-23). The radius circle
// can run past the screen; pins in it still load.
const LEVEL: Record<number, number> = { 500: 2, 1000: 3, 2000: 4 };
const NAVER_ZOOM: Record<number, number> = { 500: 17, 1000: 16, 2000: 15 };

// The chips' lucide icons as markup (Kakao overlays are plain DOM). From lucide-react 1.74: utensils, megaphone,
// circle-question-mark, shopping-bag, heart.
const ICON: Record<string, string> = {
  food: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  news: '<path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/><path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14"/><path d="M8 6v8"/>',
  question: '<circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 016 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/>',
  life: '<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>',
  daily: '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
};
const clean = (s: string) => s.replace(/[<&]/g, '');

function stopEl(p: TownPin, on: boolean, onPick: () => void, t: Tr) {
  const b = document.createElement('button');
  b.className = `tw-stop${on ? ' on' : ''}`;
  b.innerHTML = `<span class="tw-ic ${p.mode}"></span>${p.mode === 'subway' || on ? `<span>${clean(stopLabel(p.name).replace(/\s*\(.*\)$/, ''))}</span>` : ''}`
    + `${p.reports ? `<b class="r">${p.reports}</b>` : ''}${p.posts ? `<b class="p">${p.posts}</b>` : ''}`;
  b.setAttribute('aria-label', [stopLabel(p.name),p.reports ? t('town.mapReports', { n: p.reports }) : '', p.posts ? t('town.mapPosts', { n: p.posts }) : ''].filter(Boolean).join(' '));
  b.onclick = onPick;
  return b;
}

function storyEl(s: StoryPin, on: boolean, onPick: () => void, t: Tr) {
  const b = document.createElement('button');
  b.className = `tw-drop ${s.category}${on ? ' on' : ''}`;
  b.innerHTML = '<svg class="tw-drop-bg" viewBox="0 0 26 32" aria-hidden="true"><path d="M13 30.5S1.5 20 1.5 12.5a11.5 11.5 0 0 1 23 0C24.5 20 13 30.5 13 30.5z"/></svg>'
    + `<svg class="tw-drop-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[s.category] ?? ''}</svg>`;
  b.setAttribute('aria-label', `${kindLabel(s.category, t)}: ${s.title}`);
  b.onclick = onPick;
  return b;
}

function spotEl(s: SpotPin, on: boolean, onPick: () => void, t: Tr) { // a map report: kind color and emoji, its title's first 8 characters
  const b = document.createElement('button');
  b.className = `tw-pin spot ${s.category}${on ? ' on' : ''}`;
  b.innerHTML = `<span>${kindEmoji(s.category)}</span><span>${clean(s.title.slice(0, 8))}</span>`;
  b.setAttribute('aria-label', t('town.mapSpot', { kind: kindLabel(s.category, t), title: s.title }));
  b.onclick = onPick;
  return b;
}

/** A 주인장 픽 맛집 on the map (the page passes them only under the 맛집 chip, near a cluster of them). */
export type FoodPin = { id: string; lat: number; lng: number; name: string; rating: number };

function foodEl(f: FoodPin, on: boolean, onPick: () => void, t: Tr) {
  const b = document.createElement('button');
  b.className = `tw-pin food${on ? ' on' : ''}`;
  b.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON.food}</svg>`
    + (f.rating ? `<span>★${f.rating}</span>` : '') + (on ? `<span>${clean(f.name.slice(0, 14))}</span>` : '');
  b.setAttribute('aria-label', f.rating ? t('town.mapFood', { name: f.name, rating: f.rating }) : `${t('town.picks')} ${f.name}`); // rating 0 = none shown
  b.onclick = onPick;
  return b;
}

function accEl(a: AccPin, on: boolean, onPick: () => void, t: Tr) { // lucide triangle-alert
  const b = document.createElement('button');
  b.className = `tw-acc${a.kind === 'live' ? '' : ' dim'}${on ? ' on' : ''}`;
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
  b.setAttribute('aria-label', `${t('town.seoul')} ${accName(a.type, t, a.kind)}`);
  b.onclick = onPick;
  return b;
}

/** lift: px to keep me above the centre (half the peeking sheet), so I sit in the part of the map I can see. recenter: bump to come
 *  back to me without moving. Order (z): 정류장 2, me 3, 이야기·맛집 4, 제보·사고 5, the picked one 6–7. */
export default function TownMap({ naver, kakao, at, radius, pins, spots, stories, accs, foods, layers, picked, onPick, lift, recenter }: {
  naver?: any | false; kakao?: any | false; at: LatLng; radius: number; pins: TownPin[]; spots: SpotPin[]; stories: StoryPin[]; accs: AccPin[]; foods: FoodPin[]; layers: TownLayers;
  picked: string | null; onPick: (key: string | null) => void; lift: number; recenter: number;
}) {
  const t = useT();
  const names = useStopNames(); // pins redraw once the stop-name file is in
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const me = useRef<any[]>([]), dots = useRef<any[]>([]);
  const onPickRef = useRef(onPick);
  useEffect(() => { onPickRef.current = onPick; });
  const useNaver = !!naver;
  const ll = (p: LatLng) => (useNaver ? new naver.maps.LatLng(p.lat, p.lng) : new kakao.maps.LatLng(p.lat, p.lng));

  useEffect(() => {
    if (!useNaver && !kakao) return;
    if (useNaver) {
      const m = map.current = keptNaverMap(naver, 'stops', box.current!, at, NAVER_ZOOM[radius] ?? 16).map;
      const l = naver.maps.Event.addListener(m, 'click', () => onPickRef.current(null));
      return () => {
        naver.maps.Event.removeListener(l);
        [...me.current, ...dots.current].forEach(o => o.setMap(null)); me.current = []; dots.current = [];
      };
    }
    const m = map.current = keptMap(kakao, 'stops', box.current!, at, LEVEL[radius] ?? 3).map;
    const off = () => onPickRef.current(null); // a tap on the map, not a pin, closes the card
    kakao.maps.event.addListener(m, 'click', off);
    return () => {
      kakao.maps.event.removeListener(m, 'click', off);
      [...me.current, ...dots.current].forEach(o => o.setMap(null)); me.current = []; dots.current = [];
    };
  }, [naver, kakao]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // me and the radius: the map comes back to me
    const m = map.current;
    if (!m || (!useNaver && !kakao)) return;
    me.current.forEach(o => o.setMap(null));
    if (useNaver) {
      const w = box.current?.clientWidth || 360, h = box.current?.clientHeight || 640;
      m.setSize(new naver.maps.Size(w, h));
      m.setZoom(NAVER_ZOOM[radius] ?? 16, false);
      m.setCenter(ll(at));
      if (lift) {
        const pr = m.getProjection(), p = pr.fromCoordToOffset(ll(at));
        m.setCenter(pr.fromOffsetToCoord(new naver.maps.Point(p.x, p.y + lift)));
      }
      me.current = [
        new naver.maps.Circle({ center: ll(at), radius, map: m, strokeWeight: 1.5, strokeColor: CIRCLE.color, strokeOpacity: CIRCLE.line,
          fillColor: CIRCLE.color, fillOpacity: CIRCLE.fill }),
        naverOverlay(naver, m, at, ME_HTML, 3, 0.5),
      ];
      return;
    }
    m.relayout(); // this screen's size, not the 지도 tab's
    m.setLevel(LEVEL[radius] ?? 3);
    m.setCenter(ll(at));
    if (lift) {
      const pr = m.getProjection(), p = pr.containerPointFromCoords(ll(at));
      m.setCenter(pr.coordsFromContainerPoint(new kakao.maps.Point(p.x, p.y + lift)));
    }
    me.current = [
      new kakao.maps.Circle({ center: ll(at), radius, map: m, strokeWeight: 1.5, strokeColor: CIRCLE.color, strokeOpacity: CIRCLE.line,
        fillColor: CIRCLE.color, fillOpacity: CIRCLE.fill }),
      new kakao.maps.CustomOverlay({ position: ll(at), map: m, zIndex: 3, content: ME_HTML }),
    ];
  }, [naver, kakao, at.lat, at.lng, radius, recenter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // markers: redrawn without moving the map
    if (!map.current || (!useNaver && !kakao)) return;
    dots.current.forEach(o => o.setMap(null));
    const add = (pos: LatLng, z: number, el: HTMLElement, yAnchor = 0.5) => {
      if (useNaver) {
        const orig = el.onclick;
        el.onclick = e => { e.stopPropagation(); orig?.call(el, e); };
        return naverOverlay(naver, map.current, pos, el, z, yAnchor);
      }
      return new kakao.maps.CustomOverlay({ position: ll(pos), map: map.current, yAnchor, clickable: true, zIndex: z, content: el });
    };
    const tap = (k: string) => () => onPick(k === picked ? null : k);
    dots.current = [
      ...(layers.stop ? pins.map(p => add(p, p.key === picked ? 6 : 2, stopEl(p, p.key === picked, tap(p.key), t))) : []),
      ...(layers.story ? stories.map(s => { const k = `story:${s.id}`; return add(s, k === picked ? 7 : 4, storyEl(s, k === picked, tap(k), t), 1); }) : []),
      ...(layers.spot ? spots.map(s => { const k = `spot:${s.id}`; return add(s, k === picked ? 7 : 5, spotEl(s, k === picked, tap(k), t)); }) : []),
      ...(layers.acc ? accs.map(a => { const k = `acc:${a.id}`; return add(a, k === picked ? 7 : 5, accEl(a, k === picked, tap(k), t)); }) : []),
      ...foods.map(f => { const k = `food:${f.id}`; return add(f, k === picked ? 7 : 4, foodEl(f, k === picked, tap(k), t)); }),
    ];
  }, [naver, kakao, pins, spots, stories, accs, foods, layers, picked, t, names]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="tw-map-box" />;
}
