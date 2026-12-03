'use client';
// 외출 모드 (시안 "홈 · 외출 모드"): the ways I can go from here (lib/directions.ts) as chips; the picked way shows the stop to board at
// with its buses' live arrivals (one stop polled, like the hero), and opens 길찾기 to the way's hub to compare with the subway.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Footprints } from 'lucide-react';
import type { Arrival } from '@/lib/alert-logic.ts';
import type { Direction } from '@/lib/directions.ts';
import { snapNear, type LatLng } from '@/lib/geo.ts';
import { walkSec } from '@/lib/direct-route.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { stationName } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import type { Lang } from '@/lib/i18n/index.ts';
import { minText } from './MyBusHero.tsx';
import Tick from './Tick.tsx';

/** 공덕·삼각지: hub names short, without 역 or the bracketed part. */
export const hubLabel = (n: string, lang: Lang) => (lang === 'ko' ? n : stationName(n, lang)).replace(/\s*\(.*?\)/g, '');
export const mapTo = (p: LatLng & { name: string }) => `/map?to=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}`;

export default function HomeDirections({ pos }: { pos: LatLng }) {
  const t = useT();
  const lang = useLang();
  const q = snapNear(pos), key = `${q.lng},${q.lat}`; // one CDN copy for the people around
  const [ways, setWays] = useState<Direction[] | null>(null);
  const [sel, setSel] = useState(0);
  useEffect(() => {
    setWays(null); setSel(0);
    const c = new AbortController();
    fetch(`/api/places/directions?near=${key}`, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).then(d => setWays(d?.directions ?? []), () => {});
    return () => c.abort();
  }, [key]);
  if (ways === null) return <div className="card hd"><div className="skeleton hd-skel" /></div>;
  if (!ways.length) return null;
  const hubName = (n: string) => hubLabel(n, lang);
  const w = ways[sel] ?? ways[0];
  return (
    <section className="card hd" aria-label={t('home.dir.title')}>
      <div className="hd-title">{t('home.dir.title')}</div>
      <div className="hd-chips" role="group" aria-label={t('home.dir.title')}>
        {ways.map((x, i) => (
          <button key={x.key} type="button" aria-pressed={i === sel} onClick={() => setSel(i)}>{t('home.dir.way', { name: x.hubs.map(hubName).join('·') })}</button>
        ))}
      </div>
      <Way key={w.key} w={w} hub={hubName(w.to.name)} />
    </section>
  );
}

function Way({ w, hub }: { w: Direction; hub: string }) {
  const t = useT();
  const now = useNow(10_000);
  const [live, setLive] = useState<{ list: Arrival[]; at: number } | null | undefined>(undefined);
  const url = `/api/stations/${w.stop.region}/${w.stop.id}/arrivals`;
  useEffect(() => pollVisible(async () => {
    const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    setLive(p => (d ? { list: d.arrivals as Arrival[], at: dataTime(Date.now(), d.age) } : p ?? null));
    return d ? arrivalPollMs(d.arrivals) : 30_000;
  }), [url]);
  const ids = new Set(w.routes.map(r => r.id));
  const buses = (live?.list ?? []).filter(a => ids.has(String(a.routeId)) && a.predictTimeSec1 !== null)
    .sort((a, b) => a.predictTimeSec1! - b.predictTimeSec1!).slice(0, 3);
  const walk = Math.max(1, Math.round(walkSec(w.stop.d) / 60));
  return (
    <div className="hd-way">
      <Link className="hd-stop" href={`/buses?stop=${w.stop.region}:${w.stop.id}`}>
        <span><b>{stopLabel(w.stop.name)}</b><small><Footprints size={13} aria-hidden /> {t('home.dir.walk', { n: walk })}</small></span>
        <ChevronRight size={16} aria-hidden />
      </Link>
      {live === undefined ? <div className="skeleton hd-skel" />
        : buses.length ? (
          <ul className="hd-buses">
            {buses.map(a => (
              <li key={a.routeId}>
                <span className="hh-badge bus">{a.routeName}</span>
                <b><Tick>{minText(secLeft(a.predictTimeSec1!, live!.at, now), t)}</Tick></b>
                {a.locationNo1 !== null && <small>{t('home.stopsAway', { n: a.locationNo1 })}</small>}
              </li>
            ))}
          </ul>
        ) : <p className="muted hd-none">{t('home.dir.none', { routes: w.routes.slice(0, 3).map(r => r.no).join(', ') })}</p>}
      <Link className="hd-go" href={mapTo(w.to)}>{t('home.dir.go', { name: hub })} <ChevronRight size={14} aria-hidden /></Link>
    </div>
  );
}
