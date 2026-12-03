'use client';
// 집 찾기 (온보딩, 집으로 가기의 "집 등록"): real addresses from 네이버 Geocoding (/api/places/address) first, then the 길찾기 place
// search (/api/places); a picked one becomes 내 집 on this device, with its address. A 빌라 no search knows by name: pick it on the map.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Map as MapIcon, MapPin, Search } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import type { HomePlace } from '@/lib/prefs.ts';
import type { LatLng } from '@/lib/geo.ts';
import { START } from '@/lib/map-view.ts';
import { keptNaverMap, loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

export default function HomePlaceSearch({ onPick }: { onPick: (p: HomePlace) => void }) {
  const t = useT();
  const lang = useLang();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Place[] | null>(null);
  const [onMap, setOnMap] = useState(false);
  useEffect(() => {
    const s = q.trim();
    setList(null);
    if (s.length < 2) return;
    const c = new AbortController();
    const get = (u: string) => fetch(u, { signal: c.signal }).then(r => (r.ok ? r.json() : null), () => null).then(d => (d?.places ?? []) as Place[]);
    const qs = `q=${encodeURIComponent(s)}&lang=${lang}`;
    const id = setTimeout(() => Promise.all([get(`/api/places/address?${qs}`), get(`/api/places?${qs}`)])
      .then(([addr, places]) => !c.signal.aborted && setList([...addr.slice(0, 3), ...places].slice(0, 6))), 300);
    return () => { clearTimeout(id); c.abort(); };
  }, [q, lang]);
  const pick = (p: { name: string; addr?: string; lng: number; lat: number }) => onPick({ name: p.name, lng: p.lng, lat: p.lat, ...(p.addr ? { addr: p.addr } : {}) });
  if (onMap) return <HomeMapPick onPick={pick} onBack={() => setOnMap(false)} />;
  return (
    <div className="hp-search">
      <label className="hp-box">
        <Search size={18} aria-hidden />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('home.home.search')} aria-label={t('home.home.search')} />
      </label>
      {NAVER_KEY && <button type="button" className="hp-onmap" onClick={() => setOnMap(true)}><MapIcon size={16} aria-hidden />{t('home.home.onMap')}</button>}
      {list && (list.length ? (
        <ul className="hp-list">
          {list.map(p => (
            <li key={p.id}>
              <button type="button" onClick={() => pick(p)}>
                <MapPin size={16} aria-hidden /><span><b>{p.name}</b>{p.addr && <small>{p.addr}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="muted hp-none">{t('home.home.none')}</p>)}
    </div>
  );
}

type Got = { name: string; addr?: string } | null;

/** Move the map under a fixed pin; the address there (with its building name) shows as it settles. */
function HomeMapPick({ onPick, onBack }: { onPick: (p: { name: string; addr?: string; lng: number; lat: number }) => void; onBack: () => void }) {
  const t = useT();
  const lang = useLang();
  const geo = useGeo();
  const el = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<LatLng | null>(null);
  const [got, setGot] = useState<Got | undefined>(undefined); // undefined = looking up
  const [failed, setFailed] = useState(false);
  const map = useRef<any>(null);
  const centred = useRef(false); // on my location once; after that the map is the person's
  const pos = useRef(geo.pos);
  pos.current = geo.pos;
  useEffect(() => {
    let alive = true, off: any = null;
    loadNaver(NAVER_KEY!, lang).then(naver => {
      if (!alive || !el.current) return;
      centred.current = !!pos.current;
      const m = map.current = keptNaverMap(naver, 'homepick', el.current, pos.current ?? START, 17).map;
      const read = () => { const p = m.getCenter(); setAt({ lng: p.x, lat: p.y }); };
      off = naver.maps.Event.addListener(m, 'idle', read);
      read();
    }, () => alive && setFailed(true));
    return () => { alive = false; if (off) window.naver?.maps.Event.removeListener(off); };
  }, [lang]);
  useEffect(() => { // a location fix that comes after the map
    if (!geo.pos || !map.current || centred.current) return;
    centred.current = true;
    map.current.setCenter(new window.naver.maps.LatLng(geo.pos.lat, geo.pos.lng));
  }, [geo.pos]);
  useEffect(() => {
    if (!at) return;
    setGot(undefined);
    const c = new AbortController();
    const id = setTimeout(() => fetch(`/api/places/address?at=${at.lng.toFixed(5)},${at.lat.toFixed(5)}`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null)).then(d => setGot(d?.places?.[0] ?? null), () => c.signal.aborted || setGot(null)), 250);
    return () => { clearTimeout(id); c.abort(); };
  }, [at]);
  return (
    <div className="hp-search">
      <button type="button" className="hp-onmap" onClick={onBack}><ChevronLeft size={16} aria-hidden />{t('home.home.back')}</button>
      <p className="muted hp-none">{t('home.home.moveMap')}</p>
      {failed ? <p className="muted hp-none">{t('bus.view.mapFail')}</p> : (
        <div className="hp-map" ref={el} data-sheet-nodrag><MapPin className="hp-pin" size={36} aria-hidden /></div>
      )}
      <p className="hp-now"><MapPin size={16} aria-hidden /><span>{got === undefined ? <small>…</small>
        : got ? <><b>{got.name}</b>{got.addr && <small>{got.addr}</small>}</> : <small>{t('home.home.none')}</small>}</span></p>
      <button type="button" className="btn" disabled={!at || !got} onClick={() => at && got && onPick({ ...got, ...at })}>{t('home.home.pickHere')}</button>
    </div>
  );
}
