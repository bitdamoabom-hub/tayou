'use client';
// 지도 tab: bus stops around me (radius chips), or subway stations within 3km with the closest one framed.
// Kakao bills each map it creates, so: one Kakao map per visit (lib/kakao.ts keptMap), "정류장·역 찾기" links (?find=1)
// open the search alone until 지도로 보기, and if Kakao can't load the same screen runs on OpenStreetMap, then as a list.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import StationSheet, { type Station } from './StationSheet.tsx';
import { loadKakao } from '@/lib/kakao.ts';
import { kakaoView, START, type MapView } from '@/lib/map-view.ts';
import { RADIUS_OPTIONS, byDistance, distM, formatDist, pickRadius, planLoad, sideOf, snapNear, type LatLng } from '@/lib/geo.ts';
import { readMode, saveMode, type Mode } from '@/lib/mode.ts';
import { stationTitle, type SubwayStation } from '@/lib/subway.ts';
import { Bus, Map as MapIcon, TrainFront } from 'lucide-react';

const RADIUS_KEY = 'tayou.radiusM';
const LOAD_FAIL = '정류장을 불러오지 못했어요';
const SUB_FAIL = '지하철역을 불러오지 못했어요';
const SUB_RADIUS_M = 3000; // keep in sync with WIDE in app/api/subway/stations/route.ts
const LIST_N = 30;         // the list shown when no map can load

type Found = Station & { dist_m?: number };
type Engine = 'kakao' | 'osm' | 'list';

const readRadius = () => { try { return pickRadius(localStorage.getItem(RADIUS_KEY)); } catch { return pickRadius(null); } };

export default function BusMap() {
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
  const [toast, setToast] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Found[] | null>(null); // null = not searched yet
  const [searching, setSearching] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const router = useRouter();
  const modeRef = useRef<Mode>('bus');
  const [mode, setModeState] = useState<Mode>('bus');
  const [nearest, setNearest] = useState<SubwayStation | null>(null);
  const [subResults, setSubResults] = useState<SubwayStation[] | null>(null);
  const [listStops, setListStops] = useState<(Station & { dist: number })[] | null>(null);
  const [subList, setSubList] = useState<(SubwayStation & { dist: number })[] | null>(null);
  const openStation = (name: string) => router.push(`/subway?station=${encodeURIComponent(name)}`);
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  const origin = () => myPos.current ?? START;

  function drawCircle() {
    view.current?.setCircle(origin(), modeRef.current === 'subway' ? SUB_RADIUS_M : radiusRef.current);
  }

  function draw() {
    const o = origin(), r = radiusRef.current;
    const shown = held.current.filter(st => distM(o, st) <= r);
    if (view.current) view.current.showStops(shown, setSelected);
    else setListStops(byDistance(o, shown).slice(0, LIST_N));
  }

  async function loadSubway() {
    const o = origin();
    const n = snapNear(o);
    const d = await fetch(`/api/subway/stations?near=${n.lng},${n.lat}&wide=1`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (modeRef.current !== 'subway') return;
    if (!d) return setToast(SUB_FAIL);
    setToast(t => (t === SUB_FAIL ? null : t));
    const list = byDistance(o, (d.stations ?? []) as SubwayStation[]);
    view.current?.showStations(list, openStation);
    setSubList(list);
    setNearest(list[0] ?? null);
    if (!list.length) return setToast('3km 안에 지하철역이 없어요');
    // Frame me + the 3 closest stations (the closest alone can be 100 m away and hide the rest), with room for the search bar and card.
    view.current?.fit([o, ...list.slice(0, 3)]);
  }

  function setMode(m: Mode) {
    modeRef.current = m;
    setModeState(m);
    saveMode(m);
    setQ(''); setResults(null); setSubResults(null);
    if (m === 'bus') setNearest(null);
    drawCircle();
    refresh();
  }

  async function refresh() {
    if (findRef.current) return;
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
      setToast(t => (t === LOAD_FAIL ? null : t)); // keep other notices (e.g. no location permission)
      draw();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setToast(LOAD_FAIL);
    }
  }

  function locate() {
    const fallback = () => { setToast('위치를 알 수 없어 수원역 주변을 보여드려요. 위치 권한을 켜고 ◎를 눌러 주세요'); drawCircle(); refresh(); };
    if (!navigator.geolocation) return fallback();
    navigator.geolocation.getCurrentPosition(
      pos => {
        const p = myPos.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        view.current?.setMe(p);
        drawCircle();
        view.current?.center(p);
        refresh();
      },
      fallback,
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  /** Kakao, else OpenStreetMap, else a list. ?map=osm or ?map=list tries the fallbacks by hand. */
  async function openMap() {
    const my = run.current, live = () => run.current === my && !!el.current;
    const force = new URLSearchParams(location.search).get('map');
    setMapReady(false);
    let v: MapView | null = null, used: Engine = 'list';
    if (key && force !== 'osm' && force !== 'list') {
      try {
        const kakao = await loadKakao(key);
        if (!live()) return;
        v = kakaoView(kakao, el.current!, () => setMapReady(true)); used = 'kakao';
      } catch (e) { console.error('kakao map', e); }
    }
    if (!v && force !== 'list') {
      try {
        const { osmView } = await import('@/lib/osm-view.ts');
        if (!live()) return;
        v = await osmView(el.current!); used = 'osm';
        if (!live()) return v.detach();
        if (force !== 'osm') setToast('카카오 지도를 불러오지 못해 오픈스트리트맵으로 보여드려요');
      } catch (e) { console.error('osm map', e); }
    }
    if (!live()) return;
    if (used !== 'kakao') setMapReady(true);
    view.current = v;
    setEngine(used);
    locate(); // the first load waits for the location (or its failure), so there's no wasted query around 수원역
  }

  function showMap() {
    findRef.current = false;
    setFind(false);
    history.replaceState(null, '', '/map');
    openMap();
  }

  useEffect(() => {
    radiusRef.current = readRadius(); // before the map exists, so the first load already uses it
    setRadius(radiusRef.current);
    modeRef.current = readMode();
    setModeState(modeRef.current);
    const f = new URLSearchParams(location.search).has('find');
    findRef.current = f;
    setFind(f);
    if (f) { // search only: my position is just for "nearest first"
      input.current?.focus();
      navigator.geolocation?.getCurrentPosition(p => { myPos.current = { lat: p.coords.latitude, lng: p.coords.longitude }; }, () => {}, { timeout: 8000 });
    } else openMap();
    return () => { run.current++; inflight.current?.abort(); view.current?.detach(); view.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per visit

  useEffect(() => { // notices fade on their own; a load failure stays until the next successful load
    if (!toast || toast === LOAD_FAIL) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const text = q.trim();
    if (mode === 'subway') {
      if (!text) { setSearching(false); return setSubResults(null); }
      setSearching(true);
      const t = setTimeout(async () => {
        const r = await fetch(`/api/subway/stations/search?q=${encodeURIComponent(text)}`).then(r => r.json()).catch(() => null);
        setSubResults(r?.stations ?? []);
        setSearching(false);
      }, 300);
      return () => clearTimeout(t);
    }
    if (text.length < 2) { setSearching(false); return setResults(null); }
    setSearching(true);
    const t = setTimeout(async () => {
      const c = myPos.current ?? view.current?.getCenter() ?? START;
      const n = snapNear(c);
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(text)}&near=${n.lng},${n.lat}`).then(r => r.json()).catch(() => null);
      setResults((r?.stations ?? []).map((s: Found) => ({ ...s, dist_m: distM(c, s) })));
      setSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, mode]);

  function pick(s: Station) {
    setQ(''); setResults(null);
    view.current?.center(s);
    view.current?.setHighlight(s);
    setSelected(s);
  }

  function closeSheet() {
    setSelected(null);
    view.current?.setHighlight(null);
  }

  const searchedOrSearching = !!(results || subResults || searching);
  return (
    <>
      <div ref={el} className="map" />
      {!find && !mapReady && <div className="map-loading" role="status"><span className="spinner" />지도를 불러오는 중…</div>}
      <div className="searchbar">
        <div className="search-input">
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={mode === 'subway' ? '역 이름 검색' : '정류장 이름 또는 번호 검색'}
            aria-label={mode === 'subway' ? '역 검색' : '정류장 검색'} enterKeyHint="search"
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              if (mode === 'subway') { if (subResults?.length) openStation(subResults[0].name); } else if (results?.length) pick(results[0]);
            }} />
          {searching && <span className="spinner in-input" aria-label="찾는 중" />}
          {q && !searching && <button className="clear" onClick={() => setQ('')} aria-label="검색어 지우기">×</button>}
        </div>
        {results && (
          <div className="results">
            {results.length === 0 && <p className="muted" style={{ padding: '12px 14px', margin: 0 }}>검색 결과가 없어요</p>}
            {results.map(s => {
              const side = sideOf(s, results.filter(o => o.name === s.name)); // same-name stops: which one is which
              return (
                <button key={`${s.region}-${s.id}`} onClick={() => pick(s)}>
                  <div>{s.name}</div>
                  <div className="muted">
                    {[s.toward ? `${s.toward} 방면` : side && `${side} 정류장`, s.region === 'seoul' ? '서울' : '경기', s.mobile_no?.trim(), s.dist_m != null ? formatDist(s.dist_m) : null]
                      .filter(Boolean).join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {subResults && (
          <div className="results">
            {subResults.length === 0 && <p className="muted" style={{ padding: '12px 14px', margin: 0 }}>검색 결과가 없어요</p>}
            {subResults.map(s => (
              <button key={s.name} onClick={() => openStation(s.name)}>
                <div>{s.name}</div>
                <div className="muted">{[s.lines.join(', '), s.realtime ? null : '실시간 정보 없음'].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
          </div>
        )}
        {searching && !results && !subResults && <div className="results"><p className="muted" style={{ padding: '12px 14px', margin: 0 }}>찾는 중…</p></div>}
        {!searchedOrSearching && (
          <div className="radius-chips">
            <span className="mode-chips" role="group" aria-label="지도에 보일 것">
              <button aria-pressed={mode === 'bus'} onClick={() => setMode('bus')}><Bus size={16} aria-hidden /> 버스</button>
              <button aria-pressed={mode === 'subway'} onClick={() => setMode('subway')}><TrainFront size={16} aria-hidden /> 지하철</button>
            </span>
            {mode === 'bus' && !find && (
              <span className="mode-chips" role="group" aria-label="내 위치에서 정류장 표시 반경">
                {RADIUS_OPTIONS.map(r => (
                  <button key={r} aria-pressed={radius === r} onClick={() => changeRadius(r)}>{r / 1000}km</button>
                ))}
              </span>
            )}
          </div>
        )}
        {find && !searchedOrSearching && (
          <div className="card map-find">
            <p className="muted">{mode === 'subway' ? '역 이름으로 찾아요' : '정류장 이름이나 번호로 찾아요'}</p>
            <button className="btn" onClick={showMap}><MapIcon size={16} aria-hidden /> 지도로 보기</button>
          </div>
        )}
        {engine === 'list' && !find && !searchedOrSearching && (
          <div className="results map-list">
            <p className="muted" style={{ padding: '12px 14px', margin: 0 }}>지도를 불러오지 못해 가까운 {mode === 'subway' ? '역' : '정류장'}을 목록으로 보여드려요</p>
            {mode === 'bus' && listStops?.map(s => (
              <button key={`${s.region}-${s.id}`} onClick={() => setSelected(s)}>
                <div>{s.name}</div>
                <div className="muted">{[s.toward && `${s.toward} 방면`, s.mobile_no?.trim(), formatDist(s.dist)].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
            {mode === 'subway' && subList?.map(s => (
              <button key={s.name} onClick={() => openStation(s.name)}>
                <div>{s.name}</div>
                <div className="muted">{[s.lines.join(', '), formatDist(s.dist)].join(' · ')}</div>
              </button>
            ))}
          </div>
        )}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      {!find && <button className="fab" onClick={locate} aria-label="내 위치로">◎</button>}
      {mode === 'subway' && nearest && engine !== 'list' && !find && (
        <button className="map-card" onClick={() => openStation(nearest.name)}>
          {/* without my location the distance is from the map's center, not from me: don't show it as mine */}
          <span className="muted">{myPos.current ? '가장 가까운 역' : '지도 가운데에서 가까운 역'}</span>
          <b>{stationTitle(nearest.name)}{myPos.current ? ` · ${formatDist(nearest.dist ?? 0)}` : ''}</b>
          <span className="go">도착 정보 보기 ›</span>
        </button>
      )}
      {selected && <StationSheet station={selected} onClose={closeSheet} />}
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
