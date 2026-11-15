'use client';
// Home: pick 버스 or 지하철, each card with a one-line live preview (favorite when logged in, else the nearest place).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel } from '@/lib/subway-favorites.ts';
import { pickStartStop } from '@/lib/my-bus.ts';
import { loadAlerts, loadMe, loadSubwayAlerts, statusOf, type AlertItem, type Me, type SubwayAlertItem } from '@/lib/alerts-client.ts';
import { pollVisible } from '@/lib/poll.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { previewSource } from '@/lib/nearby.ts';
import { formatDist, distM } from '@/lib/geo.ts';
import { secondsLeft, type SubwayLine, type SubwayStation } from '@/lib/subway.ts';
import type { Station } from './StationSheet.tsx';
import MyAlerts from './MyAlerts.tsx';

const REFRESH_MS = 30_000;
const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);

/** Polls a JSON url while the page is visible; null url = nothing to show. */
function useLive<T>(url: string | null, pick: (d: any) => T | null): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    setV(undefined);
    if (!url) return;
    return pollVisible(async () => {
      const d = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
      setV(d ? pick(d) : null);
      return REFRESH_MS;
    });
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- pick is a pure mapper
  return v;
}

export default function HomePicker() {
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [subAlerts, setSubAlerts] = useState<SubwayAlertItem[]>([]);
  const geo = useGeo();
  const busFavs = useFavorites();
  const subFavs = useSubwayFavorites();
  const [nearStop, setNearStop] = useState<(Station & { dist: number }) | null | undefined>(undefined);
  const [nearStation, setNearStation] = useState<SubwayStation | null | undefined>(undefined);

  useEffect(() => { loadMe().then(async u => { setMe(u); if (u) { loadSubwayAlerts().then(setSubAlerts); setAlerts(await loadAlerts()); } }); }, []);
  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    fetch(`/api/stations?near=${p.lng},${p.lat}&r=1000`).then(r => r.json())
      .then(d => { const s = d.stations?.[0]; setNearStop(s ? { ...s, dist: distM(p, s) } : null); }, () => setNearStop(null));
    fetch(`/api/subway/stations?near=${p.lng},${p.lat}`).then(r => r.json())
      .then(d => setNearStation(d.stations?.[0] ?? null), () => setNearStation(null));
  }, [geo.pos]);

  const loggedIn = !!me;
  const busSrc = me === undefined || busFavs === null ? 'wait' : previewSource({ loggedIn, favCount: busFavs.length, geo: geo.state });
  const subSrc = me === undefined || subFavs === null ? 'wait' : previewSource({ loggedIn, favCount: subFavs.length, geo: geo.state });

  const watching = me ? alerts.filter(a => statusOf(a, me.pausedUntil) === 'watching') : [];
  const startKey = busFavs?.length ? pickStartStop(busFavs, watching) : null;
  const busStop: (Favorite & { dist?: number }) | null | undefined = busSrc === 'favorite'
    ? busFavs!.find(f => `${f.region}:${f.id}` === startKey) ?? busFavs![0]
    : busSrc === 'nearby' ? nearStop : null;
  const station = subSrc === 'favorite' ? subFavs![0] : subSrc === 'nearby' ? nearStation : null;

  const bus = useLive(busStop ? `/api/stations/${busStop.region}/${busStop.id}/arrivals` : null, d => {
    const a = (d.arrivals as Arrival[]).filter(x => x.predictTimeSec1 !== null).sort((x, y) => x.predictTimeSec1! - y.predictTimeSec1!)[0];
    return a ? `${a.routeName} ${mins(a.predictTimeSec1!)}` : '지금 오는 버스 정보가 없어요';
  });
  const train = useLive(station ? `/api/subway/arrivals?name=${encodeURIComponent(station.name)}` : null, d => {
    const now = Date.now();
    let best: { sec: number; text: string } | null = null;
    for (const l of (d.lines ?? []) as SubwayLine[]) for (const dir of l.directions) for (const t of dir.trains) {
      const s = secondsLeft(t, now);
      if (s.sec !== null && !s.stale && (!best || s.sec < best.sec)) best = { sec: s.sec, text: `${l.name} · ${dir.heading} 방면 ${mins(s.sec)}` };
    }
    return best?.text ?? '지금 오는 열차 정보가 없어요';
  });

  const preview = (src: string, label: string | null | undefined, live: string | null | undefined, href: string, what: string) => {
    if (src === 'ask') return <button className="pick-ask" onClick={geo.ask}>📍 위치 허용하고 가까운 {what} 보기</button>;
    if (src === 'search') return <Link className="pick-line muted" href={href}>위치가 꺼져 있어요 · {what} 찾기</Link>;
    if (src === 'wait' || label === undefined || (label && live === undefined)) return <div className="skeleton pick-skel" />;
    if (!label) return <Link className="pick-line muted" href={href}>가까운 {what}을 찾지 못했어요</Link>;
    return <Link className="pick-line" href={href}><span className="muted">{label} · </span>{live ?? '도착정보를 불러오지 못했어요'}</Link>;
  };

  const busSub = me ? `즐겨찾기 ${busFavs?.length ?? 0}곳 · 알림 ${alerts.length}개` : '내 주변 정류장';
  const subSub = subSrc === 'favorite' ? `즐겨찾기 ${subFavs!.length}곳` : nearStation ? `가까운 역 · ${nearStation.name} ${formatDist(nearStation.dist ?? 0)}` : '내 주변 역';

  return (
    <div className="page">
      <div className="home-top"><div className="wordmark">ta<em>you</em></div></div>
      <h1 className="pick-title">무엇을 타세요?</h1>

      <div className="pick-card">
        <Link className="pick-main" href="/buses">
          <span className="pick-ico" aria-hidden>🚌</span>
          <span className="grow"><b>버스</b><span className="muted">{busSub}</span></span>
          <span className="pick-go" aria-hidden>›</span>
        </Link>
        {preview(busSrc, busStop === undefined ? undefined : busStop ? favLabel(busStop) : null, bus, '/buses', '정류장')}
      </div>

      <div className="pick-card">
        <Link className="pick-main" href="/subway">
          <span className="pick-ico" aria-hidden>🚇</span>
          <span className="grow"><b>지하철</b><span className="muted">{subSub}</span></span>
          <span className="pick-go" aria-hidden>›</span>
        </Link>
        {preview(subSrc, station === undefined ? undefined : station ? subwayFavLabel(station) : null, train, '/subway', '역')}
      </div>

      <MyAlerts me={me} alerts={alerts} subway={subAlerts} />
    </div>
  );
}
