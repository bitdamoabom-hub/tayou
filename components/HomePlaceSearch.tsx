'use client';
// 집 찾기 (온보딩, 집으로 가기의 "집 등록"): real addresses from 네이버 Geocoding (/api/places/address) first, then the 길찾기 place
// search (/api/places); a picked one becomes 내 집 on this device, with its address.
import { useEffect, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import type { Place } from '@/lib/attractions.ts';
import type { HomePlace } from '@/lib/prefs.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

export default function HomePlaceSearch({ onPick }: { onPick: (p: HomePlace) => void }) {
  const t = useT();
  const lang = useLang();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Place[] | null>(null);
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
  return (
    <div className="hp-search">
      <label className="hp-box">
        <Search size={18} aria-hidden />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('home.home.search')} aria-label={t('home.home.search')} />
      </label>
      {list && (list.length ? (
        <ul className="hp-list">
          {list.map(p => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick({ name: p.name, lng: p.lng, lat: p.lat, ...(p.addr ? { addr: p.addr } : {}) })}>
                <MapPin size={16} aria-hidden /><span><b>{p.name}</b>{p.addr && <small>{p.addr}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="muted hp-none">{t('home.home.none')}</p>)}
    </div>
  );
}
