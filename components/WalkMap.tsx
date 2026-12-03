'use client';
// A place I can walk to, on the map at once (12-04, user: '지도에서 길 보기' 말고 바로 지도에): my dot, the dashed line, the pin. A tap opens
// the 지도 tab. It is that tab's own kept map, moved in here: no second map to pay for. No map could be loaded: the link alone.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Maximize2 } from 'lucide-react';
import type { LatLng } from '@/lib/geo.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { kakaoView, type MapView } from '@/lib/map-view.ts';
import { loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import { naverView } from '@/lib/naver-view.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';

export default function WalkMap({ from, to, href }: { from: LatLng; to: LatLng; href: string }) {
  const t = useT();
  const lang = useLang();
  const el = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let v: MapView | null = null, alive = true;
    const open = async () => {
      if (NAVER_KEY) {
        try { const sdk = await loadNaver(NAVER_KEY, lang); return () => naverView(sdk, el.current!, () => {}, t, lang); } catch { /* Kakao next */ }
      }
      if (!KAKAO_KEY) throw new Error('no map');
      const sdk = await loadKakao(KAKAO_KEY);
      return () => kakaoView(sdk, el.current!, () => {}, t, lang);
    };
    open().then(make => { if (alive) setView(v = make()); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; v?.detach(); };
  }, [lang, t]);
  useEffect(() => {
    if (!view) return;
    view.setMe(from);
    view.showTrip({ from, to, rides: [], roads: [] });
  }, [view, from.lng, from.lat, to.lng, to.lat]); // eslint-disable-line react-hooks/exhaustive-deps -- the points, not the objects

  if (failed) return <Link className="htr-map" href={href}>{t('home.trip.map')}<ChevronRight size={18} aria-hidden /></Link>;
  return (
    <div className="htr-walk">
      <div ref={el} className="m" aria-hidden />
      <Link href={href} aria-label={t('home.trip.mapBig')}><Maximize2 size={16} aria-hidden /></Link>
    </div>
  );
}
