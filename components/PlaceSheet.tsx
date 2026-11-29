'use client';
// 지도 탭 상세 패널 (2026-11-29 시안 B): a searched place or subway station. What to do is a button — 길찾기, and 도착 정보 for a station —
// so a row does the same thing in every language. Bus stops use StationSheet (with its own 길찾기) instead.
// Spec: docs/superpowers/specs/2026-11-29-map-search-detail-design.md
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bus, Maximize2, Navigation, TrainFront } from 'lucide-react';
import Sheet from './Sheet.tsx';
import ShowCard from './ShowCard.tsx';
import type { Station } from './StationSheet.tsx';
import type { Place } from '@/lib/attractions.ts';
import { LINES, type SubwayStation } from '@/lib/subway.ts';
import { distM, formatDist, snapNear, type LatLng } from '@/lib/geo.ts';
import { lineName, stationLabel } from '@/lib/station-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { stopTitle } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import PickInfo, { usePicks } from './PickInfo.tsx';

export type Detail = { kind: 'place'; p: Place } | { kind: 'subway'; s: SubwayStation };
export type Near = { kind: 'subway'; s: SubwayStation } | { kind: 'bus'; s: Station };
const NEAR_N = 3, NEAR_SUB_N = 2, NEAR_SUB_M = 1000; // stations leave room for at least one stop; a station 2 km off is not "nearby"
const lineColor = (name: string) => Object.values(LINES).find(l => l.name === name)?.color;

type Props = { detail: Detail; me: LatLng | null; onDirections: () => void; onPickNear: (n: Near) => void; onClose: () => void };

export default function PlaceSheet({ detail, me, onDirections, onPickNear, onClose }: Props) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  useStopNames(); // nearby stop names redraw when the translations come in
  const at: LatLng = detail.kind === 'place' ? detail.p : detail.s;
  const title = detail.kind === 'place' ? detail.p.name : stationLabel(detail.s.name, lang);
  const ko = lang === 'ko' ? null : detail.kind === 'place' ? detail.p.ko : detail.s.name;
  const near = useNear(detail.kind === 'place' ? detail.p : null);
  const pickId = detail.kind === 'place' ? detail.p.pick : undefined;
  const pick = usePicks(!!pickId)?.find(x => x.id === pickId); // 주인장 픽 맛집: its menu and hours
  const [showBig, setShowBig] = useState(false);
  const koCard = detail.kind === 'place' ? (detail.p.ko || detail.p.name) : stationLabel(detail.s.name, 'ko');
  const subCard = detail.kind === 'place'
    ? [detail.p.name !== koCard ? detail.p.name : null, pick?.t.ko.addr || detail.p.addr || null].filter(Boolean).join(' · ')
    : (title !== koCard ? title : null);

  return (
    <>
    <Sheet label={title} onClose={onClose}>
      <div className="sheet-head">
        <div className="grow">
          <h2>{title}</h2>
          <div className="muted">
            {[ko && ko !== title ? ko : null, detail.kind === 'place' ? detail.p.cat || t('route.attraction') : t('route.kindSubway'),
              me ? formatDist(distM(me, at)) : null].filter(Boolean).join(' · ')}
          </div>
          {detail.kind === 'subway' && (
            <div className="rp-routes ps-lines">{detail.s.lines.map(l => (
              <i key={l} className="rp-line" style={{ background: lineColor(l) ?? 'var(--c-subway)' }}>{lineName(l, lang)}</i>
            ))}</div>
          )}
        </div>
      </div>
      <div className="ps-acts">
        <button className="btn" onClick={onDirections}><Navigation size={18} aria-hidden /> {t('route.directions')}</button>
        {detail.kind === 'subway' && (
          <button className="btn ghost" onClick={() => router.push(`/subway?station=${encodeURIComponent(detail.s.name)}`)}>
            <TrainFront size={18} aria-hidden /> {t('route.arrivals')}
          </button>
        )}
        <button className="btn ghost ps-show" onClick={() => setShowBig(true)} aria-label={t('route.showCard')} title={t('route.showCard')}>
          <Maximize2 size={18} aria-hidden />
        </button>
      </div>
      {pick && <PickInfo pick={pick} />}
      {near.length > 0 && (
        <>
          <h3 className="ps-h">{t('route.nearby')}</h3>
          <ul className="ps-near">{near.map(n => (
            <li key={n.kind === 'bus' ? `b-${n.s.region}-${n.s.id}` : `s-${n.s.name}`}>
              <button onClick={() => onPickNear(n)}>
                {n.kind === 'bus' ? <Bus size={16} aria-hidden /> : <TrainFront size={16} aria-hidden />}
                <b>{n.kind === 'bus' ? stopTitle(n.s) : stationLabel(n.s.name, lang)}</b>
                <span className="muted">{formatDist(distM(at, n.s))}</span>
              </button>
            </li>
          ))}</ul>
        </>
      )}
    </Sheet>
    {showBig && <ShowCard ko={koCard} sub={subCard || null} prompt={t('route.showGo')} onClose={() => setShowBig(false)} />}
    </>
  );
}

/** Subway stations (two at most, within 1 km) first, then bus stops: NEAR_N around a place. Snapped like the map's own loads, so the CDN copy is shared. */
function useNear(p: Place | null): Near[] {
  const [near, setNear] = useState<Near[]>([]);
  const key = p ? `${p.lng},${p.lat}` : '';
  useEffect(() => {
    setNear([]);
    if (!p) return;
    const c = new AbortController(), n = snapNear(p);
    const get = (url: string) => fetch(url, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get(`/api/subway/stations?near=${n.lng},${n.lat}`), get(`/api/stations?near=${n.lng},${n.lat}&r=1000`)]).then(([sub, bus]) => {
      if (c.signal.aborted) return;
      const list: Near[] = [
        ...((sub?.stations ?? []) as SubwayStation[]).filter(s => (s.dist ?? 0) <= NEAR_SUB_M).slice(0, NEAR_SUB_N).map(s => ({ kind: 'subway' as const, s })),
        ...((bus?.stations ?? []) as Station[]).map(s => ({ kind: 'bus' as const, s })),
      ];
      setNear(list.slice(0, NEAR_N));
    });
    return () => c.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- key names the place's position
  return near;
}
