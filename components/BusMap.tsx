'use client';
// 지도 tab: bus stops around me (radius chips), or subway stations within 3km with the closest one framed.
// Kakao bills each map it creates, so: one Kakao map per visit (lib/kakao.ts keptMap), "정류장·역 찾기" links (?find=1)
// open the search alone until 지도로 보기, and if Kakao can't load the same screen runs on OpenStreetMap, then as a list.
// 2026-11-29 시안 B: one search for stations, places and stops; a row opens its panel (PlaceSheet, or StationSheet for a stop) with 길찾기 there.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import StationSheet, { type Station } from './StationSheet.tsx';
import SearchSuggest, { type Suggestion } from './SearchSuggest.tsx';
import TripSheet from './TripSheet.tsx';
import type { TransferNext } from '@/lib/routine-transfer.ts';
import PlaceSheet, { type Detail, type Near } from './PlaceSheet.tsx';
import { mergeHits, PLACES_N } from '@/lib/map-search.ts';
import BusRideSheet, { type BusRideFor } from './BusRideSheet.tsx';
import TripSubwayRide from './TripSubwayRide.tsx';
import TripBusPick from './TripBusPick.tsx';
import RoutineBuilder from './RoutineBuilder.tsx';
import { once } from './BusView.tsx';
import { loadMe } from '@/lib/alerts-client.ts';
import { MAX_ALSO } from '@/lib/alert-logic.ts';
import { findMySeq, type RouteStop } from '@/lib/bus-position.ts';
import { wayStopSeq } from '@/lib/bus-ride.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import { tripToRoutinePrefill, type BusLegSeqs } from '@/lib/trip-routine.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import type { NearPlace, Place } from '@/lib/attractions.ts';
import { AIRPORTS, SPOTS, nearbySights } from '@/lib/tour-spots.ts';
import { track } from '@/lib/track.ts';
import type { TripOption } from '@/lib/trip-options.ts';
import { loadKakao } from '@/lib/kakao.ts';
import { loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import { naverView } from '@/lib/naver-view.ts';
import { escArrow, kakaoView, START, type MapView } from '@/lib/map-view.ts';
import { RADIUS_OPTIONS, byDistance, devPos, distM, formatDist, pickRadius, planLoad, sideOf, snapNear, type LatLng } from '@/lib/geo.ts';
import { readMode, saveMode, type Mode } from '@/lib/mode.ts';
import { LINES, type SubwayStation } from '@/lib/subway.ts';
import type { ExitEscalator, StationEscalators } from '@/lib/escalators.ts';
import { matchKey } from '@/lib/subway-stations.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { stopKo, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';

import { ArrowRight, ArrowUpDown, Bus, ChevronRight, Clock, LocateFixed, Map as MapIcon, MapPin, MoveUpRight, Plane, Star, TrainFront, Utensils, X } from 'lucide-react';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';
import { TRIP_KEY, tripTransfer } from '@/lib/trip-guide.ts';
import { pickPlace, type FoodPick } from '@/lib/food-picks.ts';
import { NEEDS, walkMinutes, type HiddenGemPick, type MyMap, type NeedId } from '@/lib/food-tier.ts';
import GemDetailSheet from './GemDetailSheet.tsx';
import MyMapBar, { type Scope } from './food/MyMapBar.tsx';
import PublicMapsSheet from './food/PublicMapsSheet.tsx';
import { readRecent, saveRecent } from '@/lib/recent-places.ts';

const RADIUS_KEY = 'tayou.radiusM';
const LOAD_FAIL: Key = 'bus.map.loadFail'; // toasts hold dictionary keys
const SUB_FAIL: Key = 'bus.map.subFail';
const SUB_RADIUS_M = 3000; // keep in sync with WIDE in app/api/subway/stations/route.ts
const LIST_N = 30;         // the list shown when no map can load

type Found = Station & { dist_m?: number };
type Engine = 'naver' | 'kakao' | 'osm' | 'list';
type MapMode = Mode | 'food';
const NEED_COLOR = new Map(NEEDS.map(n => [n.id, n.color]));

const readRadius = () => { try { return pickRadius(localStorage.getItem(RADIUS_KEY)); } catch { return pickRadius(null); } };

export default function BusMap() {
  const t = useT();
  const lang = useLang();
  const el = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const run = useRef(0); // bumped when the screen goes: a map that finishes loading after that is dropped
  const input = useRef<HTMLInputElement>(null);
  const inflight = useRef<AbortController | null>(null);
  // Stops are loaded only around the user's location: a bigger radius fetches just the new ring, a smaller one
  // filters what's held. Moving the map never queries.
  const myPos = useRef<LatLng | null>(null);
  const radiusRef = useRef(1000);
  const held = useRef<Station[]>([]);
  const loaded = useRef<{ at: LatLng; r: number } | null>(null); // `held` has every stop within r of `at`
  const findRef = useRef(false);
  const [find, setFind] = useState(false); // search only, no map yet
  const [engine, setEngine] = useState<Engine | null>(null);
  const [radius, setRadius] = useState(1000);
  const [selected, setSelected] = useState<Station | null>(null);
  const [toast, setToast] = useState<Key | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Found[] | null>(null); // null = not searched yet
  const [searching, setSearching] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const router = useRouter();
  const modeRef = useRef<MapMode>('food');
  const [mode, setModeState] = useState<MapMode>('food');
  const [foodNeed, setFoodNeed] = useState<NeedId | 'all'>('all');
  const [scope, setScope] = useState<Scope | null>(null); // null until we know whether I have a map (내 지도 first when it has shops)
  const [myMap, setMyMap] = useState<MyMap | null>(null);
  const [other, setOther] = useState<{ token: string; title: string; handle: string } | null>(null); // ?m=<token>: someone's map, read only
  const [otherToken, setOtherToken] = useState<string | null>(null);
  const [publicOpen, setPublicOpen] = useState(false);
  const [pendingFood, setPendingFood] = useState<string | null>(null);
  const [pendingSpot, setPendingSpot] = useState<string | null>(null);
  const [dbPicks, setDbPicks] = useState<HiddenGemPick[] | null>(null);
  const [selectedGem, setSelectedGem] = useState<HiddenGemPick | null>(null);
  const [nearest, setNearest] = useState<SubwayStation | null>(null);
  const [focusedStation, setFocusedStation] = useState<SubwayStation | null>(null);
  const pinnedStationRef = useRef<SubwayStation | null>(null); // deep-linked (?station=) or user-tapped station: locate() won't yank away
  const [showEsc, setShowEsc] = useState(false);
  const [escData, setEscData] = useState<StationEscalators | null>(null);
  const [pickedExit, setPickedExit] = useState<string | null>(null);
  const [subResults, setSubResults] = useState<SubwayStation[] | null>(null);
  const [listStops, setListStops] = useState<(Station & { dist: number })[] | null>(null);
  const [nearStops, setNearStops] = useState<(Station & { dist: number })[]>([]); // the two closest, in a card under the map
  const [subList, setSubList] = useState<(SubwayStation & { dist: number })[] | null>(null);
  const subListRef = useRef<SubwayStation[]>([]);
  const openStation = (name: string) => router.push(`/subway?station=${encodeURIComponent(name)}`);
  const lineColor = (name: string) => Object.values(LINES).find(l => l.name === name)?.color ?? 'var(--c-subway)';
  // 길찾기 (2026-11-27, user): a place picked from the search turns the tab into directions (components/TripSheet.tsx) on this same map.
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [dest, setDest] = useState<Place | null>(null);
  // 시안 B (2026-11-29): a searched place or station opens its detail panel first; 길찾기 / 도착 정보 are its buttons. Bus stops open StationSheet.
  const [detail, setDetail] = useState<Detail | null>(null);
  const detailRef = useRef<Detail | null>(null);
  const [initExit, setInitExit] = useState<string | null>(null);
  const [subSearching, setSubSearching] = useState(false);
  const [placesSearching, setPlacesSearching] = useState(false);
  const [me, setMe] = useState<LatLng | null>(null); // myPos as state: live position
  const [tripFrom, setTripFrom] = useState<LatLng | null>(null); // frozen origin while a trip is open so locate() won't restart Guide
  const [fromPlace, setFromPlace] = useState<Place | null>(null); // user-picked custom starting point (null = current location)
  const [picking, setPicking] = useState<'from' | 'to' | null>(null); // searching a custom origin or new destination while in 길찾기
  const [recent, setRecent] = useState<Place[]>([]);
  const [geoOff, setGeoOff] = useState(false);
  const [rideFor, setRideFor] = useState<BusRideFor | null>(null);
  const [busPick, setBusPick] = useState<{ ride: BusRideFor; board: Extract<TransferNext, { kind: 'bus' }>; routes: { routeId: string; routeName: string }[] } | null>(null); // 길찾기: which of the leg's buses
  const [subRide, setSubRide] = useState<{ board: Extract<TransferNext, { kind: 'subway' }>; dest: string } | null>(null); // 길찾기's subway 탔어요, over the map
  const [routinePrefill, setRoutinePrefill] = useState<SetLeg | null>(null);
  const [routineBusy, setRoutineBusy] = useState(false);
  const destRef = useRef<Place | null>(null); // dest for callbacks (locate) made before it changed
  // 근처 갈만한 곳 (2026-11-29, user): the empty search box, focused, lists sights near me (else popular ones) and the airports.
  const [nearby, setNearby] = useState<NearPlace[] | null>(null);
  const [focused, setFocused] = useState(false);
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  const origin = () => myPos.current ?? START;

  function drawCircle() {
    if (modeRef.current === 'food') { view.current?.setCircle(null); return; }
    view.current?.setCircle(origin(), modeRef.current === 'subway' ? SUB_RADIUS_M : radiusRef.current);
  }

  const names = useStopNames();
  useEffect(() => { if (names && modeRef.current === 'bus') draw(); }, [names]); // pins' names once the translations are in

  function draw() {
    if (destRef.current) return; // a load that started before 길찾기 must not paint stops over the way (endTrip loads again)
    const o = origin(), r = radiusRef.current;
    const shown = held.current.filter(st => distM(o, st) <= r);
    const near = byDistance(o, shown);
    if (view.current) { view.current.showStops(shown, s => { closeDetail(); setSelected(s); }); setNearStops(near.slice(0, 2)); } // a stop pin replaces an open panel
    else setListStops(near.slice(0, LIST_N));
  }

  function focusStationByName(name: string) {
    const list = subListRef.current;
    const hit = list.find(s => s.name === name) ?? (pinnedStationRef.current?.name === name ? pinnedStationRef.current : null);
    if (!hit) return openStation(name);
    pinnedStationRef.current = hit;
    setFocusedStation(hit);
    setPickedExit(null);
    view.current?.showStations(list, focusStationByName, hit.name);
    if (!showEsc) view.current?.center(hit);
  }

  async function loadSubway() {
    const o = origin();
    const n = snapNear(o);
    const d = await fetch(`/api/subway/stations?near=${n.lng},${n.lat}&wide=1`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (modeRef.current !== 'subway' || destRef.current) return;
    if (!d) return setToast(SUB_FAIL);
    setToast(x => (x === SUB_FAIL ? null : x));
    const list = byDistance(o, (d.stations ?? []) as SubwayStation[]);
    const pinned = pinnedStationRef.current;
    const merged = pinned && !list.some(s => s.name === pinned.name) ? [pinned, ...list] : list;
    subListRef.current = merged;
    const active = pinned ?? list[0] ?? null;
    view.current?.showStations(merged, focusStationByName, active?.name ?? null);
    setSubList(list);
    setNearest(list[0] ?? null);
    if (!pinned) setFocusedStation(list[0] ?? null);
    if (!merged.length) return setToast('bus.map.noSubway');
    // Frame me + the 3 closest stations (unless a station was pinned via ?station= or user tap).
    if (!pinned) view.current?.fit([o, ...list.slice(0, 3)]);
  }

  function setMode(m: MapMode) {
    modeRef.current = m;
    setModeState(m);
    if (m !== 'food') {
      saveMode(m);
      if (new URLSearchParams(location.search).get('mode') === 'food') history.replaceState(null, '', '/map');
    }
    setQ(''); setResults(null); setSubResults(null);
    setShowEsc(false); setPickedExit(null);
    closeDetail(); setSelected(null); setSelectedGem(null);
    view.current?.showExits([], () => {});
    if (m !== 'subway') { setNearest(null); pinnedStationRef.current = null; setFocusedStation(null); }
    drawCircle();
    refresh();
  }

  async function refresh() {
    if (findRef.current) return;
    if (modeRef.current === 'food') return;
    if (modeRef.current === 'subway') return loadSubway();
    const o = snapNear(origin()), r = radiusRef.current; // ~100m grid: nearby users share the CDN-cached answer
    const plan = planLoad(loaded.current, o, r);
    if (!plan.fetch) return draw();
    inflight.current?.abort();
    const ac = (inflight.current = new AbortController());
    try {
      const res = await fetch(`/api/stations?near=${o.lng},${o.lat}&r=${r}${plan.min ? `&min=${plan.min}` : ''}`, { signal: ac.signal });
      if (!res.ok) throw new Error(String(res.status));
      const { stations } = await res.json();
      held.current = plan.min ? [...held.current, ...stations] : stations;
      loaded.current = { at: o, r };
      setToast(x => (x === LOAD_FAIL ? null : x)); // keep other notices (e.g. no location permission)
      draw();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setToast(LOAD_FAIL);
    }
  }

  function locate(manual = false) {
    if (manual) { pinnedStationRef.current = null; setShowEsc(false); setPickedExit(null); view.current?.showExits([], () => {}); }
    const dev = devPos();
    if (dev) {
      const p = myPos.current = dev;
      setMe(p); setGeoOff(false);
      view.current?.setMe(p);
      if (!destRef.current && !detailRef.current && !pinnedStationRef.current) { drawCircle(); if (modeRef.current !== 'food' || manual) view.current?.center(p); refresh(); }
      return;
    }
    const fallback = () => { setGeoOff(true); setToast('bus.map.noLoc'); if (!destRef.current && !detailRef.current && !pinnedStationRef.current) { drawCircle(); refresh(); } };
    if (!navigator.geolocation) return fallback();
    navigator.geolocation.getCurrentPosition(
      pos => {
        const p = myPos.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setMe(p); setGeoOff(false);
        view.current?.setMe(p);
        if (!destRef.current && !detailRef.current && !pinnedStationRef.current) { drawCircle(); if (modeRef.current !== 'food' || manual) view.current?.center(p); refresh(); } // 길찾기/역 상세 showing: only my dot moves
      },
      fallback,
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  /** Naver (ko/en/ja/zh), else Kakao, else OpenStreetMap, else a list. ?map=kakao|osm|list tries the fallbacks by hand. */
  async function openMap() {
    const my = run.current, live = () => run.current === my && !!el.current;
    const force = new URLSearchParams(location.search).get('map');
    setMapReady(false);
    let v: MapView | null = null, used: Engine = 'list';
    if (NAVER_KEY && force !== 'kakao' && force !== 'osm' && force !== 'list') {
      try {
        const naver = await loadNaver(NAVER_KEY, lang);
        if (!live()) return;
        v = naverView(naver, el.current!, () => setMapReady(true), t, lang); used = 'naver';
      } catch (e) { console.error('naver map', e); }
    }
    if (!v && key && force !== 'osm' && force !== 'list') {
      try {
        const kakao = await loadKakao(key);
        if (!live()) return;
        v = kakaoView(kakao, el.current!, () => setMapReady(true), t, lang); used = 'kakao';
      } catch (e) { console.error('kakao map', e); }
    }
    if (!v && force !== 'list') {
      try {
        const { osmView } = await import('@/lib/osm-view.ts');
        if (!live()) return;
        v = await osmView(el.current!, t, lang); used = 'osm';
        if (!live()) return v.detach();
        if (force !== 'osm') setToast('bus.map.osm');
      } catch (e) { console.error('osm map', e); }
    }
    if (!live()) return;
    if (used !== 'kakao' && used !== 'naver') setMapReady(true);
    view.current = v;
    setEngine(used);
    locate(); // the first load waits for the location (or its failure), so there's no wasted query around 서울역
  }

  function showMap() {
    findRef.current = false;
    setFind(false);
    history.replaceState(null, '', '/map');
    openMap();
  }

  useEffect(() => {
    setRecent(readRecent());
    radiusRef.current = readRadius(); // before the map exists, so the first load already uses it
    setRadius(radiusRef.current);
    const sp0 = new URLSearchParams(location.search);
    const mParam = sp0.get('mode');
    const initOpen = sp0.get('open');
    const initSpot = sp0.get('spot');
    const initMap = sp0.get('m');
    if (initMap) setOtherToken(initMap);
    const f = sp0.has('find');
    const initMode: MapMode = mParam === 'bus' || mParam === 'subway' ? mParam : f ? readMode() : 'food';
    modeRef.current = initMode;
    setModeState(initMode);
    if (initOpen) setPendingFood(initOpen);
    if (initSpot) setPendingSpot(initSpot);
    findRef.current = f;
    setFind(f);
    if (f) { // search only: my position is just for "nearest first"
      input.current?.focus();
      const dev = devPos();
      if (dev) setMe(myPos.current = dev);
      else navigator.geolocation?.getCurrentPosition(p => { setMe(myPos.current = { lat: p.coords.latitude, lng: p.coords.longitude }); }, () => setGeoOff(true), { timeout: 8000 });
    } else {
      openMap();
      const sp = sp0, pk = sp.get('pick'), stParam = sp.get('station'), exParam = sp.get('exit');
      if (pk) { // 홈·동네 탭 숨은 맛집의 길찾기 (DB /api/picks 우선, 정적 JSON 폴백)
        history.replaceState(null, '', '/map');
        fetch(`/api/picks/${encodeURIComponent(pk)}`).then(r => (r.ok ? r.json() : null)).then(d => {
          if (d?.pick) {
            const p = d.pick as HiddenGemPick;
            goTo({ id: `pick:${p.slug ?? p.id}`, pick: p.slug ?? undefined, name: p.name, ko: p.name, addr: p.address, cat: p.category, lng: p.lng, lat: p.lat, dist: null });
          } else {
            import('@/lib/food-picks.json').then(m => { const p = (m.default as FoodPick[]).find(x => x.id === pk); if (p) goTo(pickPlace(p, lang, null)); }, () => {});
          }
        }, () => {});
      } else if (stParam) { // 역 화면 에스컬레이터 카드 "지도에서 보기" (?station=홍대입구&exit=2) → 컴팩트 지도 에스컬레이터 뷰
        history.replaceState(null, '', '/map');
        modeRef.current = 'subway';
        setModeState('subway');
        fetch(`/api/subway/stations/search?q=${encodeURIComponent(stParam)}`)
          .then(r => (r.ok ? r.json() : null))
          .then(d => {
            const list = (d?.stations ?? []) as SubwayStation[];
            const k = matchKey(stParam);
            const hit = list.find(s => matchKey(s.name) === k) ?? list[0];
            if (hit) {
              pinnedStationRef.current = hit;
              subListRef.current = subListRef.current.some(s => s.name === hit.name) ? subListRef.current : [hit, ...subListRef.current];
              setFocusedStation(hit);
              setShowEsc(true);
              setPickedExit(exParam);
            }
          }, () => {});
      } else if (sp.has('go')) { history.replaceState(null, '', '/map'); input.current?.focus(); } // 홈 "어디 가세요?"
    }
    return () => { run.current++; inflight.current?.abort(); view.current?.detach(); view.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per visit

  useEffect(() => { // notices fade on their own; a load failure stays until the next successful load
    if (!toast || toast === LOAD_FAIL) return;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  // 맛집 모드 데이터: 남의 지도 (?m=) → 내 지도 (?mine=1) → 모두의 맛집 (?at=, 검증된 집만 가까운 순).
  useEffect(() => {
    if (mode !== 'food' || scope !== null) return;
    fetch('/api/maps/me').then(r => (r.ok ? r.json() : null)).then(d => {
      setMyMap(d?.map ?? null);
      setScope(d?.map?.count ? 'mine' : 'all');
    }, () => setScope('all'));
  }, [mode, scope]);
  useEffect(() => {
    if (mode !== 'food' || (scope === null && !otherToken)) return;
    let alive = true;
    setDbPicks(null);
    const o = myPos.current ?? START;
    const url = otherToken ? `/api/maps/${otherToken}` : scope === 'mine' ? '/api/picks?mine=1' : `/api/picks?at=${o.lng},${o.lat}`;
    fetch(url).then(r => (r.ok ? r.json() : null)).then(d => {
      if (!alive) return;
      if (otherToken) setOther(d?.map ? { token: otherToken, title: d.map.title, handle: d.map.handle } : null);
      setDbPicks(d?.picks ?? []);
    }, () => { if (alive) setDbPicks([]); });
    return () => { alive = false; };
  }, [mode, scope, otherToken]);

  const changeScope = (next: Scope) => {
    if (next === 'mine' && !myMap) return requestLogin('mymap.loginMine');
    setOtherToken(null); setOther(null); setScope(next);
  };
  const changeVisibility = (visibility: MyMap['visibility']) =>
    fetch('/api/maps/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility }) })
      .then(r => (r.ok ? r.json() : null)).then(d => { if (d?.map) setMyMap(d.map); }, () => {});
  const closeOther = () => { setOtherToken(null); setOther(null); history.replaceState(null, '', '/map'); if (scope === null) setScope('all'); };

  const pinColor = (p: HiddenGemPick) => (p.needs[0] ? NEED_COLOR.get(p.needs[0]) : undefined) ?? p.tier.color;

  // Local food mode: filtered by need and sorted nearest-first from my position (or Seoul Station).
  const foodList = useMemo(() => {
    if (!dbPicks) return [];
    const o = me ?? START;
    return (foodNeed === 'all' ? dbPicks : dbPicks.filter(p => p.needs.includes(foodNeed)))
      .map(p => ({ ...p, dist: Math.round(distM(o, p)) }))
      .sort((a, b) => a.dist - b.dist);
  }, [dbPicks, foodNeed, me]);
  const activeFoodId = selectedGem ? String(selectedGem.id) : detail?.kind === 'place' ? detail.p.pick ?? null : null;

  const gemDisplayName = (p: HiddenGemPick) => (lang === 'ko' ? p.name : p.i18n?.[lang]?.name ?? p.name);
  const gemDisplayCat = (p: HiddenGemPick) => (lang === 'ko' ? p.category : p.i18n?.[lang]?.cat ?? p.category);
  const gemToPlace = (p: HiddenGemPick): Place => ({
    id: `pick:${p.slug ?? p.id}`,
    pick: p.slug ?? undefined,
    name: gemDisplayName(p),
    ko: p.name,
    addr: p.address,
    cat: gemDisplayCat(p),
    lng: p.lng,
    lat: p.lat,
    dist: myPos.current ? Math.round(distM(myPos.current, p)) : null,
  });

  function openGem(p: HiddenGemPick) {
    closeDetail();
    setSelected(null);
    view.current?.center(p);
    setSelectedGem(p);
  }

  // Draw DB-backed 5-tier food pins when mode === 'food' and no directions trip is active.
  useEffect(() => {
    if (!engine || !view.current || mode !== 'food' || dest) return;
    view.current.setCircle(null);
    const mapFoods = foodList.map((p, i) => ({ id: String(p.id), lat: p.lat, lng: p.lng, name: gemDisplayName(p), no: i + 1, color: pinColor(p) }));
    view.current.showFoods(mapFoods, id => {
      const hit = foodList.find(x => String(x.id) === id);
      if (hit) openGem(hit);
    }, activeFoodId);
  }, [engine, mode, foodList, lang, activeFoodId, dest]); // eslint-disable-line react-hooks/exhaustive-deps -- openGem reads refs

  // Frame visible local food picks when entering food mode or switching neighborhood filters.
  // In 'all' mode, frame the 10 nearest picks so street-level pins don't clump together across 6 km.
  useEffect(() => {
    if (!engine || !view.current || mode !== 'food' || !foodList.length || dest || detail || selectedGem || pendingFood) return;
    const targets = foodNeed === 'all' ? foodList.slice(0, 10) : foodList;
    view.current.fit(targets);
  }, [engine, mode, Boolean(dbPicks), foodNeed, scope, otherToken]); // eslint-disable-line react-hooks/exhaustive-deps -- reframe on mode/need/source change only

  // Open a deep-linked local food pick (?mode=food&open=p3 or id) once map + picks are ready (StrictMode-safe).
  useEffect(() => {
    if (!engine || !pendingFood || !dbPicks) return;
    const hit = dbPicks.find(x => x.slug === pendingFood || String(x.id) === pendingFood);
    setPendingFood(null);
    history.replaceState(null, '', '/map?mode=food');
    if (hit) openGem(hit);
  }, [engine, pendingFood, dbPicks, lang]); // eslint-disable-line react-hooks/exhaustive-deps -- openGem reads refs

  // Start directions to a deep-linked popular Seoul spot (?spot=myeongdong|icn1) once map is ready.
  useEffect(() => {
    if (!engine || !pendingSpot) return;
    const hit = [...SPOTS, ...AIRPORTS].find(s => s.key === pendingSpot);
    setPendingSpot(null);
    history.replaceState(null, '', '/map');
    if (hit) goTo({ id: `spot:${hit.key}`, name: hit.name[lang], ko: hit.name.ko, addr: '', cat: '', lng: hit.lng, lat: hit.lat, dist: null });
  }, [engine, pendingSpot, lang]); // eslint-disable-line react-hooks/exhaustive-deps -- goTo reads refs

  // Fetch escalator data for the focused subway station on the map (static JSON, zero DB).
  useEffect(() => {
    setEscData(null);
    if (mode !== 'subway' || !focusedStation || detail || dest) return;
    const c = new AbortController();
    fetch(`/api/subway/escalators?name=${encodeURIComponent(focusedStation.name)}`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(d => d && setEscData(d), () => {});
    return () => c.abort();
  }, [mode, focusedStation?.name, detail, dest]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed by station name

  // Draw escalator exit pins on the map when "에스컬레이터 보기" is active for the focused station.
  useEffect(() => {
    if (!engine || !view.current || mode !== 'subway' || detail || dest) return;
    if (!showEsc || !focusedStation || !escData) {
      if (!detail && !dest) view.current.showExits([], () => {});
      return;
    }
    const list = subListRef.current.some(s => s.name === focusedStation.name) ? subListRef.current : [focusedStation, ...subListRef.current];
    view.current.showStations(list, focusStationByName, focusedStation.name);
    const onPick = (ex: ExitEscalator) => {
      setPickedExit(ex.no);
      if (ex.lat != null && ex.lng != null) view.current?.center({ lat: ex.lat, lng: ex.lng }, true);
    };
    view.current.showExits(escData.exits, onPick, pickedExit);
  }, [engine, mode, focusedStation?.name, showEsc, escData, pickedExit, detail, dest]); // eslint-disable-line react-hooks/exhaustive-deps -- callbacks read refs

  // Frame the focused station + its escalator exits cleanly when turning on "에스컬레이터 보기" or switching stations.
  useEffect(() => {
    if (!engine || !view.current || mode !== 'subway' || !showEsc || !focusedStation || !escData || detail || dest) return;
    const geo = escData.exits.filter((e): e is ExitEscalator & { lat: number; lng: number } => e.lat != null && e.lng != null);
    if (!geo.length) { view.current.center(focusedStation, true); return; }
    const target = pickedExit ? geo.find(e => e.no === pickedExit) : null;
    if (target) view.current.center({ lat: target.lat, lng: target.lng }, true);
    else if (geo.length === 1) view.current.center({ lat: geo[0].lat, lng: geo[0].lng }, true);
    else view.current.fit([focusedStation, ...geo]);
  }, [engine, mode, focusedStation?.name, showEsc, escData, detail, dest]); // eslint-disable-line react-hooks/exhaustive-deps -- only reframe on station/toggle/data load

  // One search for everything (시안 B): subway stations from 1 letter, bus stops and places from 2. Each search drops its answer
  // when the text changes before it comes, so a slow answer never paints over a newer one.
  useEffect(() => {
    const text = q.trim();
    if (!text) { setSubSearching(false); return setSubResults(null); }
    setSubSearching(true);
    const c = new AbortController();
    const id = setTimeout(async () => {
      const r = await fetch(`/api/subway/stations/search?q=${encodeURIComponent(text)}`, { signal: c.signal }).then(r => r.json()).catch(() => null);
      if (c.signal.aborted) return;
      setSubResults(r?.stations ?? []);
      setSubSearching(false);
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [q]);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setSearching(false); return setResults(null); }
    setSearching(true);
    const c = new AbortController();
    const id = setTimeout(async () => {
      const at = myPos.current ?? view.current?.getCenter() ?? START;
      const n = snapNear(at);
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(text)}&near=${n.lng},${n.lat}`, { signal: c.signal }).then(r => r.json()).catch(() => null);
      if (c.signal.aborted) return;
      setResults((r?.stations ?? []).map((s: Found) => ({ ...s, dist_m: distM(at, s) })));
      setSearching(false);
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [q]);

  // Places: Kakao + 서울 관광 명소 (/api/places), the closest few after the stations.
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2 || (dest && !picking)) { setPlacesSearching(false); return setPlaces(null); }
    setPlacesSearching(true);
    const c = new AbortController();
    const id = setTimeout(() => {
      const n = myPos.current;
      fetch(`/api/places?q=${encodeURIComponent(text)}&lang=${lang}${n ? `&near=${n.lng.toFixed(6)},${n.lat.toFixed(6)}` : ''}`, { signal: c.signal })
        .then(r => (r.ok ? r.json() : null)).then(d => { setPlaces(d?.places?.slice(0, PLACES_N) ?? []); setPlacesSearching(false); },
          () => { if (!c.signal.aborted) { setPlaces([]); setPlacesSearching(false); } }); // offline: stations and stops still show
    }, 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [q, lang, dest, picking]);

  useEffect(() => {
    if (!me) return;
    const c = new AbortController(), n = snapNear(me); // ~100 m grid: one CDN copy for everyone around
    fetch(`/api/places/near?at=${n.lng},${n.lat}&lang=${lang}&mine=1`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null)).then(d => setNearby(d?.places ?? null), () => {});
    return () => c.abort();
  }, [me, lang]);

  /** Directions to p on this map. */
  function goTo(p: Place) {
    if (findRef.current) showMap();
    if (p.id !== 'me') setRecent(saveRecent(p));
    destRef.current = p;
    setDest(p);
    setPicking(null);
    if (!fromPlace) setTripFrom(prev => prev ?? myPos.current);
    setQ(''); setResults(null); setSubResults(null); setPlaces(null);
    setSelected(null); detailRef.current = null; setDetail(null); setInitExit(null); setShowEsc(false); setPickedExit(null); view.current?.setHighlight(null); view.current?.showExits([], () => {});
    input.current?.blur();
  }

  /** Set a custom starting point (or null to return to current GPS location). */
  function pickOrigin(p: Place | null) {
    if (p) setRecent(saveRecent(p));
    setFromPlace(p);
    if (!p) { setTripFrom(myPos.current); if (!myPos.current) locate(); }
    setPicking(null);
    setQ(''); setResults(null); setSubResults(null); setPlaces(null);
    input.current?.blur();
  }

  function startPick(which: 'from' | 'to') {
    setPicking(which);
    setQ(''); setResults(null); setSubResults(null); setPlaces(null);
    setTimeout(() => input.current?.focus(), 0);
  }

  function swapEnds() {
    const cur = fromPlace ?? tripFrom;
    if (!dest || !cur) return;
    const prevFrom: Place = fromPlace ?? { id: 'me', name: t('route.myPlace'), addr: '', cat: '', lng: cur.lng, lat: cur.lat, dist: null };
    const prevDest = dest;
    if (prevDest.id === 'me') { setFromPlace(null); setTripFrom(myPos.current ?? { lng: prevDest.lng, lat: prevDest.lat }); }
    else setFromPlace(prevDest);
    destRef.current = prevFrom;
    setDest(prevFrom);
  }

  useEffect(() => { if (dest && !fromPlace && !tripFrom && me) setTripFrom(me); }, [dest, fromPlace, tripFrom, me]);

  /** A searched place or station: its panel, the map on it. */
  function openDetail(d: Detail) {
    if (findRef.current) showMap(); // the map opens around me (as for 길찾기); the panel is up at once
    setRecent(saveRecent(d.kind === 'place' ? d.p : stationPlace(d.s)));
    const at = d.kind === 'place' ? d.p : d.s;
    setQ(''); setResults(null); setSubResults(null); setPlaces(null);
    input.current?.blur(); // or the empty box would open 근처 갈만한 곳 behind the panel
    setSelected(null);
    setShowEsc(false); setPickedExit(null);
    view.current?.center(at);
    view.current?.setHighlight(modeRef.current === 'food' && d.kind === 'place' && d.p.pick ? null : at);
    detailRef.current = d;
    setDetail(d);
  }

  function closeDetail() {
    detailRef.current = null;
    setDetail(null);
    setInitExit(null);
    view.current?.setHighlight(null);
    view.current?.showExits([], () => {});
  }

  // 길찾기 from a panel: the destination named in the screen's language.
  const stationPlace = (s: SubwayStation): Place => ({ id: `sub:${s.name}`, name: stationLabel(s.name, lang), addr: '', cat: t('route.kindSubway'), lng: s.lng, lat: s.lat, dist: null });
  const stopPlace = (s: Station): Place => ({ id: `stop:${s.region}-${s.id}`, name: stopTitle(s), addr: '', cat: t('route.kindStop'), lng: s.lng, lat: s.lat, dist: null });

  const pickNear = (n: Near) => (n.kind === 'subway' ? openDetail({ kind: 'subway', s: n.s }) : pick(n.s));

  /** Back to the stops around me: TripSheet takes its way off as it goes; the stops, the circle and the map around me come back. */
  function endTrip() {
    destRef.current = null;
    setDest(null);
    setTripFrom(null);
    setFromPlace(null);
    setPicking(null);
    drawCircle();
    view.current?.center(origin());
    refresh();
  }

  /** 탔어요 on ride i of a way: a bus opens its ride sheet with my stop to get off picked; a subway train is picked on the station screen.
   *  The way's next ride goes along (the server keeps it for subscribers): in the sheet for a bus, in sessionStorage for the station screen. */
  async function rideOn(o: TripOption, i: number) {
    const r = o.rides[i], b = r.board, transfer = o.kind === 'trip' ? tripTransfer(o.trip.legs, i) ?? undefined : undefined;
    // /api/me, not the ride API: it also drops a session whose account is gone, which the ride and push APIs would take and then fail on
    if (!(await loadMe().catch(() => null))) return requestLogin(t('route.loginRide'));
    if (b.kind !== 'bus') {
      try {
        if (transfer) sessionStorage.setItem(TRIP_KEY, JSON.stringify({ lineId: b.lineId, updn: b.updn, board: b.name, transfer }));
        else sessionStorage.removeItem(TRIP_KEY);
      } catch { /* private mode: the 하차 알림 goes out alone */ }
      // the line is known and the guide stays (user, 11-29): the train I'm on is found here and its 하차 sheet opens over the map
      return setSubRide({ board: b, dest: r.off.name });
    }
    const ride: BusRideFor = { routeId: b.routeId, routeName: b.routeName, stationId: b.stationId, staOrder: null, destName: r.off.name, destAt: r.off, transfer };
    // several routes run this leg (user, 11-29: 어떤 버스를 탔는지 고르게): ask which, then that route's sheet
    if ((r.routes?.length ?? 0) > 1) return setBusPick({ ride, board: b, routes: r.routes! });
    setRideFor(ride);
  }

  /** One-click 길찾기 → 출퇴근 루틴 만들기: resolves bus stop orders from cached route stops, then opens RoutineBuilder prefilled. */
  async function makeRoutine(o: TripOption) {
    if (routineBusy) return;
    setRoutineBusy(true);
    try {
      if (!(await loadMe().catch(() => null))) return requestLogin(t('route.loginRoutine'));
      const busSeqs = new Map<number, BusLegSeqs>();
      for (const [idx, r] of o.rides.entries()) {
        if (r.board.kind !== 'bus') continue;
        const b = r.board;
        const stops = await once<RouteStop[]>(`/api/routes/${b.routeId}/stops`).catch(() => null);
        if (!stops) return setToast(LOAD_FAIL);
        const boardSeq = findMySeq(stops, b.stationId, null);
        if (boardSeq === null) return setToast(LOAD_FAIL);
        const ahead = stops.filter(s => s.seq > boardSeq);
        const offSeq = wayStopSeq(ahead, r.off.name, r.off) ?? null;
        let also: BusLegSeqs['also'];
        if (idx === 0 && (r.routes?.length ?? 0) > 1) {
          const extras = r.routes!.filter(x => x.routeId !== b.routeId).slice(0, MAX_ALSO);
          const resolved = await Promise.all(extras.map(async x => {
            const xs = await once<RouteStop[]>(`/api/routes/${x.routeId}/stops`).catch(() => null);
            const seq = xs ? findMySeq(xs, b.stationId, null) : null;
            return seq !== null ? { routeId: x.routeId, routeName: x.routeName, staOrder: seq } : null;
          }));
          also = resolved.filter((x): x is NonNullable<typeof x> => x !== null);
        }
        busSeqs.set(idx, { boardSeq, offSeq, also });
      }
      const pre = tripToRoutinePrefill(o, busSeqs);
      if (!pre) return setToast(LOAD_FAIL);
      setRoutinePrefill(pre);
    } finally {
      setRoutineBusy(false);
    }
  }

  function pick(s: Station) {
    setQ(''); setResults(null); setSubResults(null); setPlaces(null); detailRef.current = null; setDetail(null); setInitExit(null); setShowEsc(false); setPickedExit(null);
    input.current?.blur(); // or the empty box would open 근처 갈만한 곳 behind the stop's sheet
    view.current?.showExits([], () => {});
    view.current?.center(s);
    view.current?.setHighlight(s);
    setSelected(s);
  }

  function closeSheet() {
    setSelected(null);
    view.current?.setHighlight(null);
  }

  const searchedOrSearching = !!(results || subResults || places || searching || subSearching || placesSearching);
  const effectiveFrom = fromPlace ?? tripFrom;
  const spot = (s: (typeof SPOTS)[number]): Place => ({ id: `spot:${s.key}`, name: s.name[lang], ko: s.name.ko, addr: '', cat: '', lng: s.lng, lat: s.lat, dist: null });
  const around = me && nearby ? nearbySights(me, nearby) : [];
  const recentIds = new Set(recent.map(r => r.id));
  type SugRow = { kind: 'me' | 'recent' | 'spot' | 'near' | 'airport'; place: Place | null; title?: string; icon: ReactNode; meta: string };
  const sug: SugRow[] | null = (!dest || picking) && focused && !q.trim() ? [
    ...(picking === 'from' ? [{ kind: 'me' as const, place: null, title: t('route.useMyPlace'), icon: <LocateFixed aria-hidden />, meta: '' }] : []),
    ...recent.map(p => ({ kind: 'recent' as const, place: p, icon: <Clock aria-hidden />, meta: [t('route.recent'), p.cat].filter(Boolean).join(' · ') })),
    ...(around.length
      ? around.map(x => 'key' in x
        ? { kind: 'spot' as const, place: spot(x), icon: <Star aria-hidden />, meta: [formatDist(distM(me!, x)), t('route.sugPopular')].join(' · ') }
        : { kind: 'near' as const, place: { id: `att:${x.code}`, name: x.name, addr: '', cat: '', lng: x.lng, lat: x.lat, dist: x.dist },
            icon: <MapPin aria-hidden />, meta: [formatDist(x.dist), x.subway].filter(Boolean).join(' · ') })
      : SPOTS.map(s => ({ kind: 'spot' as const, place: spot(s), icon: <Star aria-hidden />, meta: t('route.sugPopular') }))
    ).filter(x => !recentIds.has(x.place.id)),
    ...AIRPORTS.map(s => ({ kind: 'airport' as const, place: spot(s), icon: <Plane aria-hidden />, meta: t('route.sugAirport') }))
      .filter(x => !recentIds.has(x.place.id)),
  ] : null;
  /** Stations, places, then stops (lib/map-search.ts); every row opens a panel (stops: StationSheet). */
  const hits = mergeHits(subResults, places, results);
  const row = (h: NonNullable<typeof hits>[number]): Suggestion => {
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
    const s = h.v, side = sideOf(s, (results ?? []).filter(o => o.name === s.name), t); // same-name stops: which one is which
    return { key: `${s.region}-${s.id}`, title: stopTitle(s), icon: <Bus aria-hidden />,
      meta: [stopKo(s), s.toward ? t('bus.dir', { dir: stopToward(s)! }) : side && t('bus.map.sideStop', { side }), t(s.region === 'seoul' ? 'bus.seoul' : 'bus.gyeonggi'), s.mobile_no?.trim(), s.dist_m != null ? formatDist(s.dist_m) : null]
        .filter(Boolean).join(' · ') };
  };
  const pickSearch = (i: number) => {
    if (sug) {
      const it = sug[i];
      if (!it) return;
      if (it.kind === 'me') return pickOrigin(null);
      if (picking === 'from') return pickOrigin(it.place!);
      if (picking === 'to') return goTo(it.place!);
      if (it.kind !== 'recent') track('tour_pick', { kind: it.kind });
      return openDetail({ kind: 'place', p: it.place! });
    }
    const h = hits?.[i];
    if (!h) return;
    if (picking) {
      const pl = h.kind === 'subway' ? stationPlace(h.v) : h.kind === 'place' ? h.v : stopPlace(h.v);
      return picking === 'from' ? pickOrigin(pl) : goTo(pl);
    }
    if (h.kind === 'subway') openDetail({ kind: 'subway', s: h.v });
    else if (h.kind === 'place') openDetail({ kind: 'place', p: h.v });
    else pick(h.v); // a stop: its sheet at once, arrivals and 길찾기 there
  };
  return (
    <>
      <div ref={el} className="map" />
      {!find && !mapReady && <div className="map-loading" role="status"><span className="spinner" />{t('bus.map.loading')}</div>}
      <div className="searchbar" onFocus={e => { if (e.target === input.current) setFocused(true); }}
        onBlur={e => { if (e.target === input.current) setFocused(false); }}>
        {dest && !picking ? (
          <div className="card ts-ends">
            <button type="button" className="ts-end-btn ts-from" onClick={() => startPick('from')} aria-label={t('route.changeFrom')}>
              {fromPlace ? <MapPin size={15} aria-hidden /> : <i className="live-dot" />}
              <span>{fromPlace ? fromPlace.name : t('route.myPlace')}</span>
            </button>
            <button type="button" className="ts-end-btn ts-to" onClick={() => startPick('to')} aria-label={t('route.changeTo')}>
              <MapPin size={15} aria-hidden />
              <b>{dest.name}</b>
            </button>
            {effectiveFrom && <button type="button" className="ts-swap" onClick={swapEnds} aria-label={t('route.swap')}><ArrowUpDown size={17} aria-hidden /></button>}
            <button type="button" className="ts-x" onClick={endTrip} aria-label={t('route.end')}><X size={18} aria-hidden /></button>
          </div>
        ) : (
          <div className={picking ? 'ts-pick-wrap' : undefined}>
            <SearchSuggest inputRef={input} value={q} onChange={setQ} onClear={() => setQ('')} searching={searching || subSearching || placesSearching}
              placeholder={t(picking === 'from' ? 'route.pickFrom' : picking === 'to' ? 'route.pickTo' : 'bus.map.phAll')}
              ariaLabel={t(picking === 'from' ? 'route.pickFrom' : picking === 'to' ? 'route.pickTo' : 'bus.map.searchAll')}
              items={sug ? sug.map(x => ({ key: x.place ? `${x.kind}-${x.place.id}` : 'me', title: x.title ?? x.place!.name, icon: x.icon, meta: x.meta })) : hits && hits.map(row)}
              onPick={pickSearch} />
            {picking && <button type="button" className="ts-pick-cancel" onClick={() => { setPicking(null); setQ(''); }} aria-label={t('common.close')}><X size={18} aria-hidden /></button>}
          </div>
        )}
        {!dest && !searchedOrSearching && (
          <div className="radius-chips">
            <span className="mode-chips" role="group" aria-label={t('bus.map.show')}>
              <button aria-pressed={mode === 'food'} onClick={() => setMode('food')}><Utensils size={16} aria-hidden /> {t('bus.map.food')}</button>
              <button aria-pressed={mode === 'bus'} onClick={() => setMode('bus')}><Bus size={16} aria-hidden /> {t('bus.map.bus')}</button>
              <button aria-pressed={mode === 'subway'} onClick={() => setMode('subway')}><TrainFront size={16} aria-hidden /> {t('bus.map.subway')}</button>
            </span>
            {mode === 'bus' && !find && (
              <span className="mode-chips" role="group" aria-label={t('bus.map.radius')}>
                {RADIUS_OPTIONS.map(r => (
                  <button key={r} aria-pressed={radius === r} onClick={() => changeRadius(r)}>{r / 1000}km</button>
                ))}
              </span>
            )}
            {mode === 'food' && !find && (other ? (
              <div className="mm-bar">
                <div className="mm-head">
                  <h1 className="mm-title">{other.title || t('mymap.whose', { name: other.handle })}</h1>
                  <button className="mm-share" onClick={closeOther}><X size={15} aria-hidden /> {t('mymap.closeOther')}</button>
                </div>
              </div>
            ) : scope && (
              <MyMapBar scope={scope} onScope={changeScope} map={myMap} onVisibility={changeVisibility} onOpenPublic={() => setPublicOpen(true)} />
            ))}
            {mode === 'food' && !find && (
              <span className="mm-chips mm-needs" role="group" aria-label={t('mymap.needs')}>
                <button aria-pressed={foodNeed === 'all'} onClick={() => setFoodNeed('all')}>{t('mymap.needAll')}</button>
                {NEEDS.map(n => (
                  <button key={n.id} aria-pressed={foodNeed === n.id} onClick={() => setFoodNeed(n.id)}>
                    <i className="mm-dot" style={{ background: n.color }} aria-hidden />{t(`need.${n.id}`)}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        {!dest && find && !searchedOrSearching && (
          <div className="card map-find">
            <p className="muted">{t(mode === 'subway' ? 'bus.map.findSubway' : mode === 'food' ? 'bus.map.findFood' : 'bus.map.findBus')}</p>
            <button className="btn" onClick={showMap}><MapIcon size={16} aria-hidden /> {t('bus.map.showMap')}</button>
          </div>
        )}
        {!dest && engine === 'list' && !find && !searchedOrSearching && (
          <div className="results map-list">
            <p className="muted" style={{ padding: '12px 14px', margin: 0 }}>{t(mode === 'subway' ? 'bus.map.listSubway' : mode === 'food' ? 'bus.map.listFood' : 'bus.map.listBus')}</p>
            {mode === 'bus' && listStops?.map(s => (
              <button key={`${s.region}-${s.id}`} onClick={() => setSelected(s)}>
                <div>{stopTitle(s)}</div>
                <div className="muted">{[stopKo(s), s.toward && t('bus.dir', { dir: stopToward(s)! }), s.mobile_no?.trim(), formatDist(s.dist)].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
            {mode === 'subway' && subList?.map(s => (
              <button key={s.name} onClick={() => openStation(s.name)}>
                <div>{stationName(s.name, lang)}</div>
                <div className="muted">{[lang === 'ko' ? null : s.name, s.lines.map(l => lineName(l, lang)).join(', '), formatDist(s.dist)].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
            {mode === 'food' && foodList.map(p => (
              <button key={p.id} onClick={() => openGem(p)}>
                <div>{gemDisplayName(p)}</div>
                <div className="muted">{[p.needs[0] ? t(`need.${p.needs[0]}`) : null, p.trust > 0 ? t('gem.trust', { n: p.trust }) : null, gemDisplayCat(p), formatDist(p.dist)].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
          </div>
        )}
      </div>
      {toast && <div className="toast" role="status">{t(toast)}</div>}
      {mode === 'bus' && engine && engine !== 'list' && !find && !dest && !detail && !selected && !selectedGem && nearStops.length > 0 && (
        <div className="map-near" role="group" aria-label={t('bus.map.nearLabel')}>
          {nearStops.map(s => (
            <button key={`${s.region}-${s.id}`} onClick={() => setSelected(s)}>
              <span className="mn-ic"><Bus size={18} aria-hidden /></span>
              <span className="grow"><b>{stopTitle(s)}</b><small>{t('bus.map.nearWalk', { min: Math.max(1, Math.round(s.dist / 70)), dist: formatDist(s.dist) })}</small></span>
              <ChevronRight size={18} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {mode === 'food' && engine && engine !== 'list' && !find && !dest && !detail && !selected && !selectedGem && foodList.length > 0 && (
        <div className="mm-foot">
          <div className="mm-over">
            <span className="mm-legend" aria-label={t('mymap.needs')}>
              {NEEDS.filter(n => foodList.some(p => p.needs[0] === n.id)).slice(0, 3).map(n => (
                <span key={n.id}><i style={{ background: n.color }} aria-hidden />{t(`need.${n.id}`)}</span>
              ))}
            </span>
            {scope === 'mine' && !other && myMap?.visibility === 'private' && <span className="mm-stamp">{t('mymap.stamp')}</span>}
          </div>
          <div className="mm-cards" role="group" aria-label={t('food.nearLabel')}>
            {foodList.slice(0, 2).map((p, i) => (
              <button key={p.id} onClick={() => openGem(p)}>
                <span className="mm-card-h">
                  <b>{i + 1} · {gemDisplayName(p)}</b>
                  <span className="mm-walk">{t('mymap.walkTo', { n: walkMinutes(p.dist) })} <ArrowRight size={13} aria-hidden /></span>
                </span>
                <span className="mm-tags">
                  {p.needs[0] && <span>{t(`need.${p.needs[0]}`)}</span>}
                  {p.topMenu && <span>{p.topMenu}</span>}
                  {p.trust > 0 && <span className="ok">{t('gem.trust', { n: p.trust })}</span>}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {!find && !dest && !showEsc && <button className="fab" onClick={() => locate(true)} aria-label={t('bus.map.locate')}>◎</button>}
      {mode === 'subway' && focusedStation && engine !== 'list' && !find && !dest && !detail && (() => {
        const isNearest = nearest?.name === focusedStation.name;
        const dist = myPos.current ? distM(myPos.current, focusedStation) : null;
        const exits = escData?.exits ?? [];
        const hasInside = (escData?.inside.length ?? 0) > 0;
        const activeExit = showEsc ? exits.find(e => e.no === pickedExit) ?? null : null;
        return (
          <div className={`map-card${showEsc ? ' esc-open' : ''}`}>
            <div className="map-card-top">
              <div className="map-card-meta">
                <span className="muted">
                  {t(isNearest ? (myPos.current ? 'bus.map.nearest' : 'bus.map.nearestCenter') : 'subway.esc.pickedStation')}
                </span>
                <b>{stationLabel(focusedStation.name, lang)}{dist !== null ? ` · ${formatDist(dist)}` : ''}</b>
              </div>
              {showEsc && (
                <button type="button" className="map-card-x" onClick={() => { setShowEsc(false); setPickedExit(null); }} aria-label={t('common.close')}>
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
            <div className="map-card-acts">
              {exits.length > 0 ? (
                <button type="button" className={`mc-btn${showEsc ? ' on' : ' pri'}`} aria-pressed={showEsc}
                  onClick={() => { const next = !showEsc; setShowEsc(next); if (!next) setPickedExit(null); }}>
                  <MoveUpRight size={14} aria-hidden />
                  {t(showEsc ? 'subway.esc.hideMap' : 'subway.esc.showMapCount', { n: exits.length })}
                </button>
              ) : hasInside ? (
                <span className="mc-hint">{t('subway.esc.insideOnly')}</span>
              ) : null}
              <button type="button" className="mc-btn" onClick={() => openStation(focusedStation.name)}>
                {t('bus.map.seeArrivals')}
              </button>
            </div>
            {showEsc && exits.length > 0 && (
              <>
                <div className="mc-exits">
                  {exits.map(ex => {
                    const on = pickedExit === ex.no;
                    const one = ex.dir !== 'both';
                    return (
                      <button key={ex.no} type="button" className={`esc-chip${one ? ' one' : ''}`} aria-pressed={on}
                        onClick={() => {
                          const next = on ? null : ex.no;
                          setPickedExit(next);
                          if (next && ex.lat != null && ex.lng != null) view.current?.center({ lat: ex.lat, lng: ex.lng }, true);
                        }}>
                        <i className="esc-dot" style={{ background: lineColor(ex.line) }} />
                        <span>{t('subway.esc.exitShort', { n: ex.no })}</span>
                        <b className="esc-arr">{ex.dir === 'both' ? escArrow(ex.dir) : t(ex.dir === 'up' ? 'subway.esc.upShort' : 'subway.esc.downShort')}</b>
                      </button>
                    );
                  })}
                </div>
                {activeExit && (
                  <div className={`esc-note mc-note${activeExit.dir !== 'both' ? ' one' : ''}`}>
                    <b>{t('subway.esc.exitFull', { n: activeExit.no })}</b>
                    {' · '}{lineName(activeExit.line, lang)}
                    {' · '}<span>{t(activeExit.dir === 'both' ? 'subway.esc.both' : activeExit.dir === 'up' ? 'subway.esc.upOnly' : 'subway.esc.downOnly')}</span>
                    {activeExit.dir === 'up' && <div className="muted">{t('subway.esc.upTip')}</div>}
                    {activeExit.dir === 'down' && <div className="muted">{t('subway.esc.downTip')}</div>}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}
      {selected && !dest && <StationSheet station={selected} onClose={closeSheet} onDirections={() => goTo(stopPlace(selected))} />}
      {selectedGem && !dest && (
        <GemDetailSheet
          pick={selectedGem}
          onUpdated={next => {
            setDbPicks(prev => (prev ? prev.map(x => (x.id === next.id ? next : x)) : prev));
            setSelectedGem(next);
          }}
          onDirections={p => { setSelectedGem(null); goTo(gemToPlace(p)); }}
          onClose={() => setSelectedGem(null)}
        />
      )}
      {publicOpen && <PublicMapsSheet onClose={() => setPublicOpen(false)} onPick={tok => { setPublicOpen(false); setOtherToken(tok); history.replaceState(null, '', `/map?m=${tok}`); }} />}
      {detail && !selected && !selectedGem && !dest && <PlaceSheet detail={detail} me={me} view={engine ? view.current : null} initialExit={initExit} onClose={closeDetail} onPickNear={pickNear}
        onDirections={() => goTo(detail.kind === 'place' ? detail.p : stationPlace(detail.s))} />}
      {dest && (effectiveFrom ? <TripSheet from={effectiveFrom} fromName={fromPlace?.name ?? null} to={dest} view={engine ? view.current : null} onPickPlace={goTo} onRide={rideOn} onRoutine={makeRoutine} routineBusy={routineBusy} />
        : <section className="ts" aria-label={t('route.title')}><div className="ts-body ts-no-from">
          {geoOff ? <p className="muted rp-msg">{t('route.fromOff')}</p>
            : <button className="btn" onClick={() => locate()}><MapPin size={16} aria-hidden /> {t('route.fromAsk')}</button>}
          <button className="btn ghost" onClick={() => startPick('from')}><LocateFixed size={16} aria-hidden /> {t('route.pickFromBtn')}</button>
        </div></section>)}
      {rideFor && <BusRideSheet bus={rideFor} onClose={() => setRideFor(null)} onSaved={() => setRideFor(null)} />}
      {busPick && <TripBusPick board={busPick.board} routes={busPick.routes} onClose={() => setBusPick(null)}
        onPick={x => { setRideFor({ ...busPick.ride, ...x }); setBusPick(null); }} />}
      {subRide && <TripSubwayRide board={subRide.board} dest={subRide.dest} onClose={() => setSubRide(null)} onSaved={() => setSubRide(null)} />}
      {routinePrefill && <RoutineBuilder prefill={routinePrefill} onClose={() => setRoutinePrefill(null)} onSaved={() => { setRoutinePrefill(null); setToast('route.routineSaved'); }} />}
    </>
  );

  function changeRadius(r: number) {
    radiusRef.current = r;
    setRadius(r);
    try { localStorage.setItem(RADIUS_KEY, String(r)); } catch { /* private mode: just not remembered */ }
    drawCircle();
    refresh();
  }
}
