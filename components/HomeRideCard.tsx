'use client';
// 홈 "지금 탑승 중" 카드: 버스 탔어요(하차 알림)가 켜져 있으면 홈 상단에서 바로 확인·위치 보기·끄기를 할 수 있다. 지하철은 메뉴 위 띠(RideBand.tsx)가 대신한다.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bus, ChevronRight } from 'lucide-react';
import { BEFORE_KEY } from './RideSheet.tsx';
import { joinRide, keepRide, readRide } from '@/lib/subway-ride-page.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useT } from '@/lib/i18n/client.tsx';
import { buzz } from '@/lib/haptics.ts';

type BusRideInfo = {
  routeId: string;
  routeName: string;
  plate: string;
  destName: string;
  destStation: string;
  destSeq: number;
  before: 0 | 1 | 2;
};

export default function HomeRideCard({ loggedIn }: { loggedIn: boolean }) {
  const t = useT();
  useStopNames();
  const [ride, setRide] = useState<BusRideInfo | null>(null);
  const [stopping, setStopping] = useState(false);

  const load = useCallback(async () => {
    if (!loggedIn) { setRide(null); return; }
    const [b, s] = await Promise.all([
      fetch('/api/bus/rides').then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/subway/rides').then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    setRide(b?.ride ?? null);
    if (s?.ride && !b?.ride) keepRide(joinRide(s.ride, readRide())); // started on another phone: the band shows it here too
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
    const ok = await fetch('/api/bus/rides', { method: 'DELETE' }).then(r => r.ok, () => false);
    setStopping(false);
    if (ok) { buzz(); setRide(null); }
  }

  const href = `/bus?${new URLSearchParams({ route: ride.routeId, name: ride.routeName, s: ride.destStation, o: String(ride.destSeq), p: ride.plate })}`;

  return (
    <section className="card hr-card" role="status" aria-label={t('home.ride.on')}>
      <div className="hr-top">
        <span className="hr-kicker">
          <i className="live-dot" aria-hidden />
          <Bus size={14} aria-hidden />
          <span>{t('home.ride.on')}</span>
        </span>
        <span className="hr-badge bus">{ride.routeName}</span>
      </div>
      <div className="hr-main">
        <div className="grow">
          <b>{t('home.ride.offAt', { dest: stopLabel(ride.destName) })}</b>
          <span className="muted">
            {t(BEFORE_KEY[ride.before])}{ride.plate ? ` · ${ride.plate.slice(-4)}` : ''}
          </span>
        </div>
        <Link className="hr-go" href={href}>{t('home.ride.view')} <ChevronRight size={15} aria-hidden /></Link>
        <button type="button" className="pill tap-pill" disabled={stopping} onClick={stop}>{t('home.ride.stop')}</button>
      </div>
    </section>
  );
}
