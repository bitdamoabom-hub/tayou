'use client';
// 집 찾기 (온보딩, 집으로 가기의 "집 등록"): the 길찾기 place search (/api/places) in a box; a picked place becomes 내 집 on this device.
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
    const id = setTimeout(() => fetch(`/api/places?q=${encodeURIComponent(s)}&lang=${lang}`, { signal: c.signal })
      .then(r => (r.ok ? r.json() : null)).then(d => setList(d?.places ?? []), () => {}), 300);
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
          {list.slice(0, 5).map(p => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick({ name: p.name, lng: p.lng, lat: p.lat })}>
                <MapPin size={16} aria-hidden /><span><b>{p.name}</b>{p.addr && <small>{p.addr}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="muted hp-none">{t('home.home.none')}</p>)}
    </div>
  );
}
