'use client';
import { useEffect, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import AlertForm from './AlertForm.tsx';
import BusView from './BusView.tsx';
import Sheet from './Sheet.tsx';
import { usePlace } from './PlaceTicker.tsx';
import { sameStop, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { buzz } from '@/lib/haptics.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { Bell, Megaphone } from 'lucide-react';

export type Station = { region: 'gg' | 'seoul'; id: string; name: string; mobile_no: string | null; lng: number; lat: number;
  heading?: number | null; toward?: string | null }; // which way buses leave (map lists only)

const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function StationSheet({ station, onClose }: { station: Station; onClose: () => void }) {
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0); // when the shown arrivals were true (fetched − server age): a failed refresh keeps them
  const now = useNow(10_000), left = (sec: number) => secLeft(sec, at, now);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [form, setForm] = useState<Arrival | null>(null);
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [saved, setSaved] = useState(false);
  const fav = !!useFavorites()?.some(f => sameStop(f, station));
  const place = usePlace(`bus_stop:${station.region}:${station.id}`); // 길 위 제보·이야기 counts
  const news = (place.groups?.length ?? 0) + (place.posts?.length ?? 0);

  useEffect(() => {
    let alive = true;
    const stop = pollVisible(async () => { // every 30 s while open and visible, 60 s when every bus is 5+ min away
      const r = await fetch(`/api/stations/${station.region}/${station.id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setError(d?.message ?? '도착정보를 불러오지 못했어요.'); return 30_000; }
      setArrivals(d.arrivals); setError(null); setAt(dataTime(Date.now(), d.age));
      return arrivalPollMs(d.arrivals);
    });
    fetch('/api/me').then(r => r.json()).then(d => alive && setLoggedIn(!!d.user)).catch(() => alive && setLoggedIn(false));
    return () => { alive = false; stop(); };
  }, [station.region, station.id]);

  return (
    <Sheet label={`${station.name} 정류장`} onClose={onClose} full={!!form || !!bus}>
      {form ? (
        <AlertForm station={station} arrival={form} onCancel={() => setForm(null)} onSaved={() => { setForm(null); setBus(null); setSaved(true); }} />
      ) : bus ? (
        <BusView target={{ routeId: String(bus.routeId), routeName: bus.routeName, dest: bus.routeDestName, stationId: station.id, staOrder: bus.staOrder, plate: bus.plateNo1, region: station.region, stopName: station.name }}
          onBack={() => setBus(null)} onAlert={loggedIn ? () => setForm(bus) : undefined} />
      ) : (
        <>
          <div className="sheet-head">
            <div className="grow">
              <h2>{station.name}</h2>
              <div className="muted">
                {station.toward ? `${station.toward} 방면 · ` : ''}{station.region === 'seoul' ? '서울' : '경기'}{station.mobile_no ? ` · 정류장 번호 ${station.mobile_no.trim()}` : ''}
              </div>
            </div>
            <button className="star" aria-pressed={fav} onClick={() => { toggleFavorite(station); buzz(); }}>{fav ? '★ 저장됨' : '☆ 즐겨찾기'}</button>
          </div>
          {news > 0 && (
            // the stop screen opens favorites only, so others are asked to save the stop first
            <a className="cm-hint" href={fav ? `/buses?stop=${station.region}:${station.id}&tab=story` : undefined} style={{ marginTop: 12 }}>
              <Megaphone size={15} aria-hidden /><span>{[place.groups?.length ? `제보 ${place.groups.length}` : null, place.posts?.length ? `이야기 ${place.posts.length}` : null].filter(Boolean).join(' · ')}</span>
              <span className="me2">{fav ? '보기 ›' : '즐겨찾기하면 볼 수 있어요'}</span>
            </a>
          )}
          {saved && <div className="banner" style={{ marginTop: 12 }}>알림을 만들었어요. <a href="/alerts"><b>알림</b></a> 탭에서 확인할 수 있어요.</div>}
          {loggedIn === false && (
            <div className="banner" style={{ marginTop: 12 }}>알림을 만들려면 <a href="/login?go=1"><b>로그인</b></a>해 주세요.</div>
          )}
          {error && !arrivals && <p className="error">{error}</p>}
          {error && arrivals && staleLabel(at, Date.now()) && <p className="muted">{staleLabel(at, Date.now())}</p>}
          {!arrivals && !error && <div aria-label="불러오는 중">{[0, 1, 2].map(i => <div key={i} className="skeleton row-skel" />)}</div>}
          {arrivals?.length === 0 && <p className="muted">지금 이 정류장에 오는 버스 정보가 없어요.</p>}
          {arrivals && [...arrivals].sort((a, b) => order(a) - order(b)).map(a => (
            <div className="row" key={`${a.routeId}-${a.staOrder}`}>
              <button className="row-main" onClick={() => setBus(a)} aria-label={`${a.routeName}번 버스 위치 보기`}>
              <div className="route">{a.routeName}</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="eta">
                  {a.predictTimeSec1 === null ? <span className="muted">도착 정보 없음</span> : mins(left(a.predictTimeSec1))}
                  {a.locationNo1 !== null && <span className="muted"> · {a.locationNo1}번째 전</span>}
                </div>
                <div className="muted ellipsis">
                  {a.routeDestName} 방면
                  {a.predictTimeSec2 !== null ? ` · 다음 ${mins(left(a.predictTimeSec2))}` : ''}
                  {a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? ` · 좌석 ${a.remainSeatCnt1}` : ''}
                </div>
              </div>
              <span className="chev" aria-hidden>›</span>
              </button>
              {loggedIn && <button className="btn ghost tap" onClick={() => setForm(a)} aria-label={`${a.routeName}번 알림 만들기`}><Bell size={14} aria-hidden /> 알림</button>}
            </div>
          ))}
        </>
      )}
    </Sheet>
  );
}
