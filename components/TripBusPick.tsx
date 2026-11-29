'use client';
// 길찾기 버스 탔어요 (2026-11-29, user: 어떤 버스를 탔는지 고르게): a leg several routes run (route.routes) asks which one I got on,
// soonest first by the stop's live arrivals (one request, the URL the cards already poll), then that route's 하차 sheet opens.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.tsx';
import { nextSecs, nextUrl, type TransferNext } from '@/lib/routine-transfer.ts';
import { useT } from '@/lib/i18n/client.tsx';

type Route = { routeId: string; routeName: string };
type Props = { board: Extract<TransferNext, { kind: 'bus' }>; routes: Route[]; onPick: (r: Route) => void; onClose: () => void };

export default function TripBusPick({ board, routes, onPick, onClose }: Props) {
  const t = useT();
  const [data, setData] = useState<Parameters<typeof nextSecs>[1] | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch(nextUrl('', board)).then(r => (r.ok ? r.json() : null), () => null).then(d => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [board.region, board.stationId]); // eslint-disable-line react-hooks/exhaustive-deps -- the stop names it

  const now = Date.now();
  const rows = routes.map(r => ({ r, s: data ? nextSecs({ ...board, ...r }, data, now)[0] ?? null : null }))
    .sort((a, b) => (a.s ?? Infinity) - (b.s ?? Infinity));
  return (
    <Sheet label={t('route.pickBus')} onClose={onClose}>
      <h2>{t('route.pickBus')}</h2>
      {data === undefined ? <div className="skeleton card-skel" /> : (
        <div className="tsr-list">
          {rows.map(({ r, s }) => (
            <button key={r.routeId} className="card tsr-row" onClick={() => onPick(r)}>
              <span className="rp-routes"><i>{r.routeName}</i></span>
              <span className="muted">{s === null ? t('route.noLive') : s < 60 ? t('route.firstSoon') : t('route.firstIn', { n: Math.round(s / 60) })}</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
