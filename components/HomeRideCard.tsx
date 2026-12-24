'use client';
// 홈 "지금 탑승 중" 카드: 탔어요(버스·지하철 하차 알림)가 켜져 있으면 홈 상단에서 바로 확인·위치 보기·끄기를 할 수 있다.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bus, ChevronRight, TrainFront } from 'lucide-react';
import { BEFORE_KEY, SUB_BEFORE_KEY } from './RideSheet.tsx';
import type { Before } from '@/lib/subway-ride.ts';
import { LINES } from '@/lib/subway.ts';
import { lineName, stationLabel } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { buzz } from '@/lib/haptics.ts';

type BusRideInfo = {
  kind: 'bus';
  routeId: string;
  routeName: string;
  plate: string;
  destName: string;
  destStation: string;
  destSeq: number;
  before: 0 | 1 | 2;
};

type SubwayRideInfo = {
  kind: 'subway';
  lineId: string;
  updn: string;
  trainNo: string;
  destName: string;
  before: Before;
};

export type ActiveRide = BusRideInfo | SubwayRideInfo;

export default function HomeRideCard({ loggedIn }: { loggedIn: boolean }) {
  const t = useT();
  const lang = useLang();
  useStopNames();
  const [ride, setRide] = useState<ActiveRide | null>(null);
  const [stopping, setStopping] = useState(false);

  const load = useCallback(async () => {
    if (!loggedIn) { setRide(null); return; }
    const [b, s] = await Promise.all([
      fetch('/api/bus/rides').then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/subway/rides').then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (b?.ride) setRide({ kind: 'bus', ...b.ride });
    else if (s?.ride) setRide({ kind: 'subway', ...s.ride });
    else setRide(null);
  }, [loggedIn]);

  useEffect(() => {
    load();
    if (!loggedIn) return;
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loggedIn, load]);

  if (!ride) return null;

  async function stop() {
    if (!ride || stopping) return;
    setStopping(true);
    const url = ride.kind === 'bus' ? '/api/bus/rides' : '/api/subway/rides';
    const ok = await fetch(url, { method: 'DELETE' }).then(r => r.ok, () => false);
    setStopping(false);
    if (ok) { buzz(); setRide(null); }
  }

  const line = ride.kind === 'subway' ? LINES[ride.lineId] : null;
  const dest = ride.kind === 'bus' ? stopLabel(ride.destName) : stationLabel(ride.destName, lang);
  const badgeText = ride.kind === 'bus' ? ride.routeName : line ? lineName(line.name, lang) : t('home.subway');
  const beforeLabel = t(ride.kind === 'bus' ? BEFORE_KEY[ride.before] : SUB_BEFORE_KEY[ride.before]);
  const href = ride.kind === 'bus'
    ? `/bus?${new URLSearchParams({ route: ride.routeId, name: ride.routeName, s: ride.destStation, o: String(ride.destSeq), p: ride.plate })}`
    : `/subway?station=${encodeURIComponent(ride.destName)}`;

  return (
    <section className="card hr-card" role="status" aria-label={t('home.ride.on')}>
      <div className="hr-top">
        <span className="hr-kicker">
          <i className="live-dot" aria-hidden />
          {ride.kind === 'bus' ? <Bus size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />}
          <span>{t('home.ride.on')}</span>
        </span>
        <span className={`hr-badge${ride.kind === 'bus' ? ' bus' : ''}`} style={line ? { background: line.color } : undefined}>
          {badgeText}
        </span>
      </div>
      <div className="hr-main">
        <div className="grow">
          <b>{t('home.ride.offAt', { dest })}</b>
          <span className="muted">
            {beforeLabel}{ride.kind === 'bus' && ride.plate ? ` · ${ride.plate.slice(-4)}` : ''}
          </span>
        </div>
        <Link className="hr-go" href={href}>{t('home.ride.view')} <ChevronRight size={15} aria-hidden /></Link>
        <button type="button" className="pill tap-pill" disabled={stopping} onClick={stop}>{t('home.ride.stop')}</button>
      </div>
    </section>
  );
}
