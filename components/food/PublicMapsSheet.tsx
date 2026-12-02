'use client';
// 남의 비밀 지도 엿보기 (시안 B): 전체 공개 지도를 종이 카드로 (작은 지도 띠·제목·닉네임·N곳).
import { useEffect, useState } from 'react';
import Sheet from '../Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type PublicMap = { token: string; title: string; handle: string; count: number };
const DOTS = ['#C2361C', '#2F7A3E', '#3B3A7A']; // 시안 B mini map: up to 3 pins, decoration only

export default function PublicMapsSheet({ onPick, onClose }: { onPick: (token: string) => void; onClose: () => void }) {
  const t = useT();
  const [maps, setMaps] = useState<PublicMap[] | null>(null);
  useEffect(() => {
    fetch('/api/maps/public').then(r => r.ok ? r.json() : null).then(d => setMaps(d?.maps ?? []), () => setMaps([]));
  }, []);
  return (
    <Sheet label={t('mymap.othersTitle')} onClose={onClose}>
      <h2 className="mm-h">{t('mymap.othersTitle')}</h2>
      {maps === null ? <div className="skeleton card-skel" /> : maps.length === 0 ? <p className="muted">{t('mymap.othersEmpty')}</p> : (
        <ul className="mm-maps">
          {maps.map(m => (
            <li key={m.token}>
              <button onClick={() => onPick(m.token)}>
                <span className="mm-strip" aria-hidden>{DOTS.slice(0, Math.min(m.count, 3)).map(c => <i key={c} style={{ background: c }} />)}</span>
                <b>{m.title || t('mymap.whose', { name: m.handle })}</b>
                <small>{m.handle} · {t('mymap.count', { n: m.count })}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
