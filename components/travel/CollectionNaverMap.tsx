'use client';
// Real Naver Cloud Platform Web Dynamic Map JS SDK v3 for Local Collections (/collections).
// Renders live Naver Map tiles in the user's language (ko/en/ja/zh) with current-page rating pins
// and subtle secondary dots for other filtered spots so dense Hannam-dong clusters stay crisp and tappable.
import { useEffect, useRef, useState } from 'react';
import type { FoodPick, PickLang } from '@/lib/food-picks.ts';
import type { LatLng } from '@/lib/geo.ts';
import { keptNaverMap, loadNaver, NAVER_KEY, naverOverlay } from '@/lib/naver.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

const CUISINE_COLOR: Record<string, string> = {
  korean: '#b91c1c',
  bbq: '#c2410c',
  western: '#0f766e',
  japanese: '#1d4ed8',
  seafood: '#0369a1',
  cafe: '#15803d',
  bar: '#6d28d9',
};

const FORK_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';
const CAFE_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/></svg>';
const BAR_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 22h8"/><path d="M12 15v7"/><path d="M17 2H7l1 9a4 4 0 0 0 8 0Z"/></svg>';

function pinIconSvg(pick: FoodPick): string {
  if (pick.cuisineCode === 'bar') return BAR_SVG;
  if (pick.cuisineCode === 'cafe') return CAFE_SVG;
  return FORK_SVG;
}

function makePinEl(
  pick: FoodPick,
  name: string,
  opts: { selected: boolean; onPage: boolean; pageIndex: number },
  onSelect: () => void,
): HTMLButtonElement {
  const color = CUISINE_COLOR[pick.cuisineCode ?? 'korean'] ?? '#007a96';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.style.setProperty('--pin-c', color);
  btn.setAttribute('aria-pressed', opts.selected ? 'true' : 'false');
  btn.setAttribute('aria-label', pick.rating > 0 ? `${name} ${pick.rating.toFixed(1)}` : name);

  if (opts.selected) {
    btn.className = 'v3-nmap-pin sel';
    const ico = document.createElement('span');
    ico.className = 'v3-nmap-ico';
    ico.innerHTML = pinIconSvg(pick);
    const lbl = document.createElement('span');
    lbl.className = 'v3-nmap-lbl';
    lbl.textContent = name.length > 14 ? `${name.slice(0, 14)}…` : name;
    btn.append(ico, lbl);
    if (pick.rating > 0) {
      const rate = document.createElement('span');
      rate.className = 'v3-nmap-rate';
      rate.textContent = pick.rating.toFixed(1);
      btn.appendChild(rate);
    }
  } else if (opts.onPage) {
    btn.className = 'v3-nmap-pin';
    const num = document.createElement('span');
    num.className = 'v3-nmap-num';
    num.textContent = String(opts.pageIndex + 1);
    btn.appendChild(num);
    if (pick.rating > 0) {
      const rate = document.createElement('span');
      rate.className = 'v3-nmap-rate';
      rate.textContent = pick.rating.toFixed(1);
      btn.appendChild(rate);
    }
  } else {
    btn.className = 'v3-nmap-dot';
  }

  btn.onclick = e => {
    e.stopPropagation();
    onSelect();
  };
  return btn;
}

export default function CollectionNaverMap({
  picks,
  pagePicks,
  center,
  activeId,
  expanded,
  fitKey,
  fitNonce,
  panNonce,
  onSelect,
}: {
  picks: FoodPick[];
  pagePicks: FoodPick[];
  center: LatLng;
  activeId: string | null;
  expanded: boolean;
  fitKey: string;
  fitNonce: number;
  panNonce: number;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const pickLang: PickLang = lang === 'tw' ? 'zh' : lang;

  const boxRef = useRef<HTMLDivElement>(null);
  const naverRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const onSelectRef = useRef(onSelect);
  useEffect(() => { onSelectRef.current = onSelect; });

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  // 1. Load real Naver Maps JS SDK v3 in current UI language and mount persistent map instance.
  useEffect(() => {
    let alive = true;
    if (!NAVER_KEY) {
      setStatus('error');
      return;
    }
    setStatus('loading');
    loadNaver(NAVER_KEY, lang).then(naver => {
      if (!alive || !boxRef.current) return;
      naverRef.current = naver;
      const { map } = keptNaverMap(naver, 'collections', boxRef.current, center, 15);
      mapRef.current = map;
      setStatus('ready');
    }, () => {
      if (alive) setStatus('error');
    });
    return () => {
      alive = false;
      markersRef.current.forEach(m => { try { m.setMap(null); } catch { /* ignore */ } });
      markersRef.current = [];
    };
  }, [lang]);

  // 2. Keep real Naver Map sized crisply on container expand/collapse and window resize.
  useEffect(() => {
    const naver = naverRef.current;
    const map = mapRef.current;
    const el = boxRef.current;
    if (status !== 'ready' || !naver || !map || !el) return;
    const syncSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        map.setSize(new naver.maps.Size(w, h));
        naver.maps.Event.trigger(map, 'resize');
      }
    };
    const id = requestAnimationFrame(syncSize);
    window.addEventListener('resize', syncSize);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', syncSize);
    };
  }, [status, expanded]);

  // 3. Draw real Naver Map markers: numbered pins for current page (1..8), compact dots for other pages.
  useEffect(() => {
    const naver = naverRef.current;
    const map = mapRef.current;
    if (status !== 'ready' || !naver || !map) return;

    markersRef.current.forEach(m => { try { m.setMap(null); } catch { /* ignore */ } });
    markersRef.current = [];

    const pageIndexMap = new Map<string, number>();
    pagePicks.forEach((p, idx) => pageIndexMap.set(p.id, idx));

    for (const pick of picks) {
      const selected = pick.id === activeId;
      const pageIndex = pageIndexMap.get(pick.id) ?? -1;
      const onPage = pageIndex >= 0;
      const el = makePinEl(pick, pick.t[pickLang].name, { selected, onPage, pageIndex }, () => onSelectRef.current(pick.id));
      const zIndex = selected ? 50 : onPage ? 20 + (10 - pageIndex) : 5;
      const marker = naverOverlay(naver, map, { lat: pick.lat, lng: pick.lng }, el, zIndex, 0.5);
      markersRef.current.push(marker);
    }
  }, [status, picks, pagePicks, activeId, pickLang]);

  // 4. Fit bounds around current page pins cleanly on filter/page/recenter change.
  useEffect(() => {
    const naver = naverRef.current;
    const map = mapRef.current;
    if (status !== 'ready' || !naver || !map) return;
    const targetList = pagePicks.length > 0 ? pagePicks : picks;
    if (!targetList.length) {
      map.setCenter(new naver.maps.LatLng(center.lat, center.lng));
      map.setZoom(15, false);
      return;
    }
    if (targetList.length === 1) {
      map.setCenter(new naver.maps.LatLng(targetList[0].lat, targetList[0].lng));
      map.setZoom(16, false);
      return;
    }
    const bounds = new naver.maps.LatLngBounds();
    for (const p of targetList) bounds.extend(new naver.maps.LatLng(p.lat, p.lng));
    try {
      map.fitBounds(bounds, { top: 68, right: 24, bottom: 88, left: 24 });
      if (map.getZoom() > 17) map.setZoom(17, false);
    } catch {
      map.setCenter(new naver.maps.LatLng(center.lat, center.lng));
    }
  }, [status, fitKey, fitNonce]);

  // 5. Smoothly pan real Naver Map to the selected restaurant when tapped.
  useEffect(() => {
    if (panNonce === 0) return;
    const naver = naverRef.current;
    const map = mapRef.current;
    if (status !== 'ready' || !naver || !map || !activeId) return;
    const target = picks.find(p => p.id === activeId);
    if (!target) return;
    const ll = new naver.maps.LatLng(target.lat, target.lng);
    if (map.getZoom() < 16) map.setZoom(16, true);
    map.panTo(ll);
  }, [status, activeId, panNonce]);

  return (
    <div className="v3-nmap-host">
      <div ref={boxRef} className="v3-nmap-canvas" />
      {status === 'loading' && (
        <div className="v3-nmap-state" role="status">
          <span className="pill">{t('v3.col.mapLoading')}</span>
        </div>
      )}
      {status === 'error' && (
        <div className="v3-nmap-state" role="alert">
          <p className="muted" style={{ margin: 0 }}>{t('bus.view.mapFail')}</p>
        </div>
      )}
    </div>
  );
}
