'use client';
// 탑승 띠: the way back to the 탑승 화면 from any tab, one line above the tab bar, from 탔어요 until 15 minutes after getting off.
// Read from the ride this phone keeps and counted by the clock, so it costs no polling and works without a signal; the page itself sets the due time right.
// Not on /subway: the page is there, or the station screen with its own banner. Design: docs/design/ride-bar-samples-2026-12-26 (1). CSS: .rl-*
import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { LineDot, TrainSide } from './RideBits.tsx';
import { useLang, usePath, useT } from '@/lib/i18n/client.tsx';
import { stationShort } from '@/lib/station-names.ts';
import { bareName, keepRide, leftMin, readRide, RIDE_EVENT, ridePhase, rideShare, type RideKept } from '@/lib/subway-ride-page.ts';
import { toneVars } from '@/lib/subway-sign.ts';
import { LINES } from '@/lib/subway.ts';

const TICK_MS = 5000;

export default function RideBand() {
  const tr = useT(), lang = useLang(), path = usePath();
  const off = /^\/subway(\/|$)/.test(path);
  const [ride, setRide] = useState<RideKept | null>(null);
  useEffect(() => {
    if (off) return;
    const read = () => setRide(readRide()); // a new object each time: the minutes move on too
    read();
    const t = setInterval(() => { if (document.visibilityState === 'visible') read(); }, TICK_MS);
    addEventListener(RIDE_EVENT, read); document.addEventListener('visibilitychange', read);
    return () => { clearInterval(t); removeEventListener(RIDE_EVENT, read); document.removeEventListener('visibilitychange', read); };
  }, [off]);

  // Started elsewhere (길찾기, another phone), so the page never asked when it is due: ask once per screen.
  const blank = !off && ride && !ride.due && !ride.done ? ride.trainNo : '';
  useEffect(() => {
    const r = blank && readRide();
    if (!r) return;
    fetch(`/api/subway/line?${new URLSearchParams({ line: r.lineId, station: r.destName, updn: r.updn, ride: r.trainNo })}`).then(x => (x.ok ? x.json() : null)).catch(() => null).then(d => {
      const k = readRide();
      if (d?.ride && k?.trainNo === r.trainNo && !k.due && !k.done) keepRide({ ...k, ...(d.ride.there ? { done: Date.now() } : { due: d.ride.due }) });
    });
  }, [blank, path]);

  const line = ride && LINES[ride.lineId];
  if (off || !ride || !line) return null;
  const now = Date.now(), phase = ridePhase(ride, null, now), min = leftMin(ride, null, now), name = bareName(stationShort(ride.destName, lang));
  return (
    <Link href="/subway" className={`rl-band ${phase}`} style={{ ...toneVars(line.color), '--p': rideShare(ride, now) } as CSSProperties}>
      <LineDot id={ride.lineId} />
      <span className="rl-text">{phase === 'near' ? tr('subway.rp.offHere') : tr(phase === 'after' ? 'subway.rp.arrived' : min ? 'subway.rl.to' : 'subway.rl.going', { name })}</span>
      {phase === 'after' ? <span className="rl-exit">{tr('subway.rl.exits')}</span>
        : phase === 'near' ? ride.out && <span className="rl-door"><small>{ride.out[0]}</small>{ride.out[1]}</span>
        : min && <span className="rl-min">{tr(min <= 1 ? 'subway.rp.minSoon' : 'subway.rp.min', { n: min })}</span>}
      <ChevronRight size={20} aria-hidden />
      {phase === 'ride' && <span className="rl-rail" aria-hidden="true"><TrainSide /></span>}
    </Link>
  );
}
