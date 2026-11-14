'use client';
import { useEffect, useRef, useState } from 'react';
import StationSheet, { type Station } from './StationSheet.tsx';
import { RADIUS_OPTIONS, distM, formatDist, pickRadius, planLoad, sideOf, type LatLng } from '@/lib/geo.ts';

declare global { interface Window { kakao: any } }

const FALLBACK = { lat: 37.2667, lng: 127.0011 }; // 수원역 (spec: used when location is denied)
const START_LEVEL = 3;                            // street level: stop names and buildings readable
const RADIUS_KEY = 'tayou.radiusM';
const LOAD_FAIL = '정류장을 불러오지 못했어요';

type Found = Station & { dist_m?: number };

function loadKakao(key: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.kakao?.maps) return window.kakao.maps.load(() => resolve(window.kakao));
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=clusterer&autoload=false`;
    s.onload = () => window.kakao.maps.load(() => resolve(window.kakao));
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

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
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  const origin = () => myPos.current ?? FALLBACK;

  function drawCircle() {
    const { kakao } = window, o = origin();
    circle.current?.setMap(null);
    circle.current = new kakao.maps.Circle({
      center: new kakao.maps.LatLng(o.lat, o.lng), radius: radiusRef.current, map: map.current,
      strokeWeight: 1.5, strokeColor: '#1f7aec', strokeOpacity: 0.6, fillColor: '#1f7aec', fillOpacity: 0.06,
    });
  }

  function draw() {
    const { kakao } = window, o = origin(), r = radiusRef.current;
    cluster.current.clear();
    cluster.current.addMarkers(held.current.filter(st => distM(o, st) <= r).map(st => {
      const mk = new kakao.maps.Marker({ position: new kakao.maps.LatLng(st.lat, st.lng), title: st.name });
      kakao.maps.event.addListener(mk, 'click', () => setSelected(st));
      return mk;
    }));
  }

  async function refresh() {
    if (!map.current) return;
    const o = origin(), r = radiusRef.current;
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
    if (text.length < 2) { setSearching(false); return setResults(null); }
    setSearching(true);
    const t = setTimeout(async () => {
      const c = myPos.current ?? (map.current ? { lat: map.current.getCenter().getLat(), lng: map.current.getCenter().getLng() } : FALLBACK);
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(text)}&near=${c.lng},${c.lat}`).then(r => r.json()).catch(() => null);
      setResults(r?.stations ?? []);
      setSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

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
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="정류장 이름 또는 번호 검색" aria-label="정류장 검색"
            enterKeyHint="search" onKeyDown={e => { if (e.key === 'Enter' && results?.length) pick(results[0]); }} />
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
                    {[side && `${side} 정류장`, s.region === 'seoul' ? '서울' : '경기', s.mobile_no?.trim(), s.dist_m != null ? formatDist(s.dist_m) : null]
                      .filter(Boolean).join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {searching && !results && <div className="results"><p className="muted" style={{ padding: '12px 14px', margin: 0 }}>찾는 중…</p></div>}
        {!results && !searching && (
          <div className="radius-chips" role="group" aria-label="내 위치에서 정류장 표시 반경">
            {RADIUS_OPTIONS.map(r => (
              <button key={r} aria-pressed={radius === r} onClick={() => changeRadius(r)}>{r / 1000}km</button>
            ))}
          </div>
        )}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      <button className="fab" onClick={locate} aria-label="내 위치로">◎</button>
      {selected && <StationSheet station={selected} onClose={closeSheet} />}
    </>
  );
}
