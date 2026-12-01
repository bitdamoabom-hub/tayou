'use client';
// 남의 비밀 지도 엿보기: 전체 공개 지도 목록 (제목·닉네임·N곳).
import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import Sheet from '../Sheet.tsx';
import { useT } from '@/lib/i18n/client.tsx';

type PublicMap = { token: string; title: string; handle: string; count: number };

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
        <ul className="add-list">
          {maps.map(m => (
            <li key={m.token}>
              <button className="mm-row" onClick={() => onPick(m.token)}>
                <span className="grow"><b>{m.title || t('mymap.whose', { name: m.handle })}</b><span className="muted">{m.handle} · {t('mymap.count', { n: m.count })}</span></span>
                <ChevronRight size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
