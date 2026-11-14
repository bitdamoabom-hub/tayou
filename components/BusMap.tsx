'use client';
import { useEffect, useRef, useState } from 'react';
import StationSheet, { type Station } from './StationSheet.tsx';
import { NEAR_M, viewInside, type LatLng } from '@/lib/geo.ts';

declare global { interface Window { kakao: any } }

const FALLBACK = { lat: 37.2667, lng: 127.0011 }; // 수원역 (spec: used when location is denied)
const START_LEVEL = 3;                            // street level: stop names and buildings readable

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

export default function BusMap() {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const cluster = useRef<any>(null);
  const me = useRef<any>(null);
  const inflight = useRef<AbortController | null>(null);
  const loadedAt = useRef<LatLng | null>(null); // center of the last load: every stop within NEAR_M of it is on the map
  const [selected, setSelected] = useState<Station | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Station[]>([]);
  const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  async function refresh() {
    const m = map.current;
    if (!m) return;
    const b = m.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast(), c = m.getCenter();
    const view = { sw: { lat: sw.getLat(), lng: sw.getLng() }, ne: { lat: ne.getLat(), lng: ne.getLng() } };
    if (loadedAt.current && viewInside(view, loadedAt.current, NEAR_M)) return; // already loaded, skip the refetch
    inflight.current?.abort();
    const ac = (inflight.current = new AbortController());
    try {
      const r = await fetch(`/api/stations?bbox=${sw.getLng()},${sw.getLat()},${ne.getLng()},${ne.getLat()}&center=${c.getLng()},${c.getLat()}`, { signal: ac.signal });
      const data = await r.json();
      const { kakao } = window;
      cluster.current.clear();
      loadedAt.current = null;
      if (data.tooWide) return setToast('지도를 조금 더 확대해 주세요');
      setToast(null);
      cluster.current.addMarkers(data.stations.map((s: Station) => {
        const mk = new kakao.maps.Marker({ position: new kakao.maps.LatLng(s.lat, s.lng), title: s.name });
        kakao.maps.event.addListener(mk, 'click', () => setSelected(s));
        return mk;
      }));
      loadedAt.current = { lat: c.getLat(), lng: c.getLng() };
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setToast('정류장을 불러오지 못했어요');
    }
  }

  function locate() {
    const { kakao } = window;
    navigator.geolocation?.getCurrentPosition(
      pos => {
        const here = new kakao.maps.LatLng(pos.coords.latitude, pos.coords.longitude);
        map.current.setLevel(START_LEVEL);
        map.current.setCenter(here);
        me.current?.setMap(null);
        me.current = new kakao.maps.CustomOverlay({
          position: here, map: map.current,
          content: '<div style="width:16px;height:16px;border-radius:50%;background:#1f7aec;border:3px solid #fff;box-shadow:0 0 0 2px rgba(31,122,236,.35)"></div>',
        });
      },
      () => setToast('위치 권한이 없어 수원역 근처에서 시작해요'),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    loadKakao(key).then(kakao => {
      if (cancelled || !el.current) return;
      map.current = new kakao.maps.Map(el.current, { center: new kakao.maps.LatLng(FALLBACK.lat, FALLBACK.lng), level: START_LEVEL });
      cluster.current = new kakao.maps.MarkerClusterer({ map: map.current, averageCenter: true, minLevel: 7 });
      kakao.maps.event.addListener(map.current, 'idle', refresh);
      refresh();
      locate();
    }).catch(() => setToast('지도를 불러오지 못했어요'));
    return () => { cancelled = true; };
  }, [key]);

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/stations/search?q=${encodeURIComponent(q.trim())}`).then(r => r.json()).catch(() => null);
      setResults(r?.stations ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  function pick(s: Station) {
    setQ(''); setResults([]);
    map.current?.setLevel(3);
    map.current?.setCenter(new window.kakao.maps.LatLng(s.lat, s.lng));
    setSelected(s);
  }

  if (!key) return <div className="page"><p className="error">NEXT_PUBLIC_KAKAO_JS_KEY가 설정되지 않았어요.</p></div>;

  return (
    <>
      <div ref={el} className="map" />
      <div className="searchbar">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="정류장 이름 또는 번호 검색" aria-label="정류장 검색" />
        {results.length > 0 && (
          <div className="results">
            {results.map(s => (
              <button key={`${s.region}-${s.id}`} onClick={() => pick(s)}>
                {s.name} <span className="muted">{s.mobile_no}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      <button className="fab" onClick={locate} aria-label="내 위치로">◎</button>
      {selected && <StationSheet station={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
