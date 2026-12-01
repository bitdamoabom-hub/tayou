'use client';
// 글쓰기 위치 단계: drag the map under a fixed pin (or 현재 위치). Borrows the 'stops' map (keptMap: Kakao bills per map made), so the
// 동네 map is unmounted while the sheet is open. Without Kakao: 현재 위치 사용 only. Spec: 2026-11-20-map-report-design.md.
import { useEffect, useRef, useState } from 'react';
import { keptMap } from '@/lib/kakao.ts';
import { keptNaverMap } from '@/lib/naver.ts';
import { dongPlace, inArea, SPOT_MAX } from '@/lib/community.ts';
import { devPos, type LatLng } from '@/lib/geo.ts';
import { LocateFixed, MapPin } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key } from '@/lib/i18n/index.ts';

export type Picked = { at: LatLng; spot: string; dong: { key: string; name: string } | null };
const START = { lat: 37.5663, lng: 126.9779 }; // 서울시청, when there's no location
const OUT: Key = 'bus.loc.out';

const here = () => {
  const dev = devPos();
  if (dev) return Promise.resolve(dev);
  return new Promise<LatLng | null>(res => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { timeout: 8000 })
    : res(null));
};

export default function LocationPicker({ naver, kakao, start, onPick }: { naver?: any | false; kakao?: any | false; start: LatLng | null; onPick: (p: Picked | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const t = useT();
  const [spot, setSpot] = useState<string | null>(null);
  const [note, setNote] = useState<Key | null>(null); // a dictionary key
  const hasMap = !!naver || !!kakao;

  useEffect(() => {
    if (!hasMap) return;
    const geo = kakao ? new kakao.maps.services.Geocoder() : null;
    let seq = 0;
    const lookup = (at: LatLng) => {
      const n = ++seq;
      if (!inArea(at)) { setSpot(null); setNote(OUT); return onPick(null); }
      setNote(null);
      if (!geo) {
        const s = t('bus.loc.picked');
        setSpot(s);
        return onPick({ at, spot: s, dong: null });
      }
      Promise.all([
        new Promise<any>(res => geo.coord2Address(at.lng, at.lat, (r: any, s: string) => res(s === kakao.maps.services.Status.OK ? r[0] : null))),
        new Promise<any>(res => geo.coord2RegionCode(at.lng, at.lat, (r: any, s: string) => res(s === kakao.maps.services.Status.OK ? r : null))),
      ]).then(([addr, region]) => {
        if (n !== seq) return; // moved again since
        const s = (addr?.road_address?.address_name ?? addr?.address?.address_name ?? t('bus.loc.picked')).slice(0, SPOT_MAX);
        const d = dongPlace(region);
        setSpot(s);
        onPick({ at, spot: s, dong: d && { key: d.key, name: d.name } });
      });
    };
    if (naver) {
      const m = map.current = keptNaverMap(naver, 'stops', box.current!, start ?? START, 16).map;
      const idle = () => { const c = m.getCenter(); lookup({ lat: c.lat(), lng: c.lng() }); };
      const l = naver.maps.Event.addListener(m, 'idle', idle);
      idle();
      return () => naver.maps.Event.removeListener(l);
    }
    const m = map.current = keptMap(kakao, 'stops', box.current!, start ?? START, 3).map;
    const idle = () => { const c = m.getCenter(); lookup({ lat: c.getLat(), lng: c.getLng() }); };
    kakao.maps.event.addListener(m, 'idle', idle);
    idle();
    return () => kakao.maps.event.removeListener(m, 'idle', idle);
  }, [naver, kakao]); // eslint-disable-line react-hooks/exhaustive-deps

  async function useHere() {
    setNote('bus.loc.checking');
    const at = await here();
    if (!at) return setNote('bus.loc.failed');
    if (naver) return map.current?.setCenter(new naver.maps.LatLng(at.lat, at.lng)); // idle does the rest
    if (kakao) return map.current?.setCenter(new kakao.maps.LatLng(at.lat, at.lng)); // idle does the rest
    if (!inArea(at)) { setNote(OUT); return onPick(null); }
    const near = t('bus.loc.near');
    setNote(null); setSpot(near);
    onPick({ at, spot: near, dong: null });
  }

  return (
    <div className="lp">
      {hasMap && (
        <div className="lp-map" data-sheet-nodrag>
          <div ref={box} className="tw-map-box" />
          <MapPin className="lp-pin" size={34} aria-hidden />
        </div>
      )}
      <div className="lp-row">
        <span className="grow">{spot ? <b>{spot}</b> : <span className="muted">{t(hasMap ? 'bus.loc.drag' : 'bus.loc.canUse')}</span>}</span>
        <button className="btn ghost" onClick={useHere}><LocateFixed size={15} aria-hidden /> {t(hasMap ? 'bus.loc.here' : 'bus.loc.useHere')}</button>
      </div>
      {note && <p className={note === OUT ? 'error' : 'muted'} style={{ margin: 0, fontSize: 13 }}>{t(note)}</p>}
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>{t('bus.loc.public')}</p>
    </div>
  );
}
