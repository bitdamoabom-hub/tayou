'use client';
// 지도 tab: bus stops around me (radius chips), or subway stations within 3km with the closest one framed.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import StationSheet, { type Station } from './StationSheet.tsx';
import { loadKakao } from '@/lib/kakao.ts';
import { RADIUS_OPTIONS, byDistance, distM, formatDist, pickRadius, planLoad, sideOf, snapNear, type LatLng } from '@/lib/geo.ts';
import { readMode, saveMode, type Mode } from '@/lib/mode.ts';
import { stationTitle, type SubwayStation } from '@/lib/subway.ts';
import { MARKER_H, MARKER_TIP, MARKER_W, markerStep, stopMarkerSvg } from '@/lib/stop-marker.ts';
import { Bus, TrainFront } from 'lucide-react';

const FALLBACK = { lat: 37.2667, lng: 127.0011 }; // 수원역 (spec: used when location is denied)
const START_LEVEL = 3;                            // street level: stop names and buildings readable
const RADIUS_KEY = 'tayou.radiusM';
const LOAD_FAIL = '정류장을 불러오지 못했어요';
const SUB_FAIL = '지하철역을 불러오지 못했어요';
const SUB_RADIUS_M = 3000; // keep in sync with WIDE in app/api/subway/stations/route.ts

type Found = Station & { dist_m?: number };

const readRadius = () => { try { return pickRadius(localStorage.getItem(RADIUS_KEY)); } catch { return pickRadius(null); } };

export default function BusMap() {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const cluster = useRef<any>(null);
  const me = useRef<any>(null);
  const circle = useRef<any>(null);
  const highlight = useRef<any>(null);
  const inflight = useRef<AbortController | null>(null);
  // Stops are loaded only around the user's location: a bigger radius fetches just the new ring, a smaller one
  // filters what's held. Moving the map never queries (keeps Neon usage down).
  const myPos = useRef<LatLng | null>(null);
  const radiusRef = useRef(1000);
  const held = useRef<Station[]>([]);
  const loaded = useRef<{ at: LatLng; r: number } | null>(null); // `held` has every stop within r of `at`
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
  const pins = useRef<any[]>([]); // subway station overlays
  const pinImages = useRef(new Map<string, any>()); // bus stop marker images, one per arrow step
  const [nearest, setNearest] = useState<SubwayStation | null>(null);
  const [subResults, setSubResults] = useState<SubwayStation[] | null>(null);
  const openStation = (name: string) => router.push(`/subway?station=${encodeURIComponent(name)}`);
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  const origin = () => myPos.current ?? FALLBACK;

  function drawCircle() {
    const { kakao } = window, o = origin();
    circle.current?.setMap(null);
    circle.current = new kakao.maps.Circle({
      center: new kakao.maps.LatLng(o.lat, o.lng), radius: modeRef.current === 'subway' ? SUB_RADIUS_M : radiusRef.current, map: map.current,
      strokeWeight: 1.5, strokeColor: '#1f7aec', strokeOpacity: 0.6, fillColor: '#1f7aec', fillOpacity: 0.06,
    });
  }

  function pinImage(heading: number | null | undefined) {
    const { kakao } = window, step = markerStep(heading), k = String(step);
    if (!pinImages.current.has(k)) {
      pinImages.current.set(k, new kakao.maps.MarkerImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(stopMarkerSvg(step))}`,
        new kakao.maps.Size(MARKER_W, MARKER_H), { offset: new kakao.maps.Point(MARKER_TIP.x, MARKER_TIP.y) }));
    }
    return pinImages.current.get(k);
  }

  function draw() {
    const { kakao } = window, o = origin(), r = radiusRef.current;
    cluster.current.clear();
    cluster.current.addMarkers(held.current.filter(st => distM(o, st) <= r).map(st => {
      const mk = new kakao.maps.Marker({ position: new kakao.maps.LatLng(st.lat, st.lng), title: st.toward ? `${st.name} · ${st.toward} 방면` : st.name, image: pinImage(st.heading) });
      kakao.maps.event.addListener(mk, 'click', () => setSelected(st));
      return mk;
    }));
  }

  function clearPins() {
    pins.current.forEach(p => p.setMap(null));
    pins.current = [];
  }

  async function loadSubway() {
    const { kakao } = window, o = origin();
    cluster.current.clear();
    const q = snapNear(o);
    const d = await fetch(`/api/subway/stations?near=${q.lng},${q.lat}&wide=1`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (modeRef.current !== 'subway') return;
    if (!d) return setToast(SUB_FAIL);
    setToast(t => (t === SUB_FAIL ? null : t));
    const list = byDistance(o, (d.stations ?? []) as SubwayStation[]);
    clearPins();
    pins.current = list.map((st, i) => {
      const b = document.createElement('button');
      b.className = `sub-pin${i === 0 ? ' near' : ''}`;
      b.textContent = st.name;
      b.setAttribute('aria-label', `${stationTitle(st.name)} 도착 정보 보기`);
      b.onclick = () => openStation(st.name);
      return new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(st.lat, st.lng), content: b, map: map.current, yAnchor: 1.3, zIndex: i === 0 ? 3 : 2, clickable: true });
    });
    setNearest(list[0] ?? null);
    if (!list.length) return setToast('3km 안에 지하철역이 없어요');
    // Frame me + the 3 closest stations (the closest alone can be 100 m away and hide the rest), with room for the search bar and card.
    const bounds = new kakao.maps.LatLngBounds();
    bounds.extend(new kakao.maps.LatLng(o.lat, o.lng));
    list.slice(0, 3).forEach(st => bounds.extend(new kakao.maps.LatLng(st.lat, st.lng)));
    map.current.setBounds(bounds, 150, 60, 170, 60);
  }

  function setMode(m: Mode) {
    modeRef.current = m;
    setModeState(m);
    saveMode(m);
    setQ(''); setResults(null); setSubResults(null);
    if (!map.current) return;
    if (m === 'bus') { clearPins(); setNearest(null); }
    drawCircle();
    refresh();
  }

  async function refresh() {
    if (!map.current) return;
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
    const { kakao } = window;
    const fallback = () => { setToast('위치를 알 수 없어 수원역 주변을 보여드려요. 위치 권한을 켜고 ◎를 눌러 주세요'); drawCircle(); refresh(); };
    if (!navigator.geolocation) return fallback();
    navigator.geolocation.getCurrentPosition(
      pos => {
        myPos.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const here = new kakao.maps.LatLng(myPos.current.lat, myPos.current.lng);
        me.current?.setMap(null);
        me.current = new kakao.maps.CustomOverlay({
          position: here, map: map.current, zIndex: 3,
          content: '<div style="width:16px;height:16px;border-radius:50%;background:#1f7aec;border:3px solid #fff;box-shadow:0 0 0 2px rgba(31,122,236,.35)"></div>',
        });
        drawCircle();
        map.current.setLevel(START_LEVEL);
        map.current.setCenter(here);
        refresh();
      },
      fallback,
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function changeRadius(r: number) {
    radiusRef.current = r;
    setRadius(r);
    try { localStorage.setItem(RADIUS_KEY, String(r)); } catch { /* private mode: just not remembered */ }
    drawCircle();
    refresh();
  }

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    radiusRef.current = readRadius(); // before the map exists, so the first load already uses it
    setRadius(radiusRef.current);
    modeRef.current = readMode();
    setModeState(modeRef.current);
    loadKakao(key).then(kakao => {
      if (cancelled || !el.current) return;
      map.current = new kakao.maps.Map(el.current, { center: new kakao.maps.LatLng(FALLBACK.lat, FALLBACK.lng), level: START_LEVEL });
      cluster.current = new kakao.maps.MarkerClusterer({ map: map.current, averageCenter: true, minLevel: 7 });
      kakao.maps.event.addListener(map.current, 'tilesloaded', () => setMapReady(true));
      locate(); // the first load waits for the location (or its failure), so there's no wasted query around 수원역
    }).catch(() => { setMapReady(true); setToast('지도를 불러오지 못했어요'); });
    return () => { cancelled = true; };
  }, [key]);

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
      const c = myPos.current ?? (map.current ? { lat: map.current.getCenter().getLat(), lng: map.current.getCenter().getLng() } : FALLBACK);
      const n = snapNear(c);
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(text)}&near=${n.lng},${n.lat}`).then(r => r.json()).catch(() => null);
      setResults((r?.stations ?? []).map((s: Found) => ({ ...s, dist_m: distM(c, s) })));
      setSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, mode]);

  function pick(s: Station) {
    const { kakao } = window;
    setQ(''); setResults(null);
    const at = new kakao.maps.LatLng(s.lat, s.lng);
    map.current?.setLevel(START_LEVEL);
    map.current?.setCenter(at);
    highlight.current?.setMap(null);
    highlight.current = new kakao.maps.CustomOverlay({
      position: at, map: map.current, yAnchor: 1, zIndex: 4,
      content: '<div style="width:22px;height:22px;margin-bottom:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#e5484d;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>',
    });
    setSelected(s);
  }

  function closeSheet() {
    setSelected(null);
    highlight.current?.setMap(null);
    highlight.current = null;
  }

  if (!key) return <div className="page"><p className="error">NEXT_PUBLIC_KAKAO_JS_KEY가 설정되지 않았어요.</p></div>;

  return (
    <>
      <div ref={el} className="map" />
      {!mapReady && <div className="map-loading" role="status"><span className="spinner" />지도를 불러오는 중…</div>}
      <div className="searchbar">
        <div className="search-input">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={mode === 'subway' ? '역 이름 검색' : '정류장 이름 또는 번호 검색'}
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
        {!results && !subResults && !searching && (
          <div className="radius-chips">
            <span className="mode-chips" role="group" aria-label="지도에 보일 것">
              <button aria-pressed={mode === 'bus'} onClick={() => setMode('bus')}><Bus size={16} aria-hidden /> 버스</button>
              <button aria-pressed={mode === 'subway'} onClick={() => setMode('subway')}><TrainFront size={16} aria-hidden /> 지하철</button>
            </span>
            {mode === 'bus' && (
              <span className="mode-chips" role="group" aria-label="내 위치에서 정류장 표시 반경">
                {RADIUS_OPTIONS.map(r => (
                  <button key={r} aria-pressed={radius === r} onClick={() => changeRadius(r)}>{r / 1000}km</button>
                ))}
              </span>
            )}
          </div>
        )}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      <button className="fab" onClick={locate} aria-label="내 위치로">◎</button>
      {mode === 'subway' && nearest && (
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
}
