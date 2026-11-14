'use client';
import { useEffect, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import AlertForm from './AlertForm.tsx';
import { sameStop, toggleFavorite, useFavorites } from '@/lib/favorites.ts';

export type Station = { region: 'gg' | 'seoul'; id: string; name: string; mobile_no: string | null; lng: number; lat: number };

const eta = (sec: number | null, loc: number | null) =>
  sec === null ? '도착 정보 없음' : `${sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`}${loc !== null ? ` · ${loc}번째 전` : ''}`;
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function StationSheet({ station, onClose }: { station: Station; onClose: () => void }) {
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [form, setForm] = useState<Arrival | null>(null);
  const [saved, setSaved] = useState(false);
  const fav = !!useFavorites()?.some(f => sameStop(f, station));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch(`/api/stations/${station.region}/${station.id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return;
      if (r?.ok) { setArrivals(d.arrivals); setError(null); } else setError(d?.message ?? '도착정보를 불러오지 못했어요.');
    };
    load();
    const t = setInterval(load, 30_000); // spec: refresh every 30s while open
    fetch('/api/me').then(r => r.json()).then(d => alive && setLoggedIn(!!d.user)).catch(() => alive && setLoggedIn(false));
    return () => { alive = false; clearInterval(t); };
  }, [station.region, station.id]);

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <section className="sheet" role="dialog" aria-label={`${station.name} 정류장`}>
        <div className="grip" />
        {form ? (
          <AlertForm station={station} arrival={form} onCancel={() => setForm(null)} onSaved={() => { setForm(null); setSaved(true); }} />
        ) : (
          <>
            <div className="sheet-head">
              <div className="grow">
                <h2>{station.name}</h2>
                <div className="muted">
                  {station.region === 'seoul' ? '서울' : '경기'}{station.mobile_no ? ` · 정류장 번호 ${station.mobile_no.trim()}` : ''}
                </div>
              </div>
              <button className="star" aria-pressed={fav} onClick={() => toggleFavorite(station)}>{fav ? '★ 즐겨찾기' : '☆ 즐겨찾기'}</button>
            </div>
            {saved && <div className="banner" style={{ marginTop: 12 }}>알림을 만들었어요. <a href="/alerts"><b>알림</b></a> 탭에서 확인할 수 있어요.</div>}
            {loggedIn === false && (
              <div className="banner" style={{ marginTop: 12 }}>알림을 만들려면 <a href="/api/auth/kakao"><b>카카오로 로그인</b></a>해 주세요.</div>
            )}
            {error && <p className="error">{error}</p>}
            {!arrivals && !error && <p className="muted">불러오는 중…</p>}
            {arrivals?.length === 0 && <p className="muted">지금 이 정류장에 오는 버스 정보가 없어요.</p>}
            {arrivals && [...arrivals].sort((a, b) => order(a) - order(b)).map(a => (
              <div className="row" key={`${a.routeId}-${a.staOrder}`}>
                <div className="route">{a.routeName}</div>
                <div className="grow">
                  <div className="eta">{eta(a.predictTimeSec1, a.locationNo1)}</div>
                  <div className="muted">
                    {a.routeDestName} 방면
                    {a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? ` · 남은좌석 ${a.remainSeatCnt1}` : ''}
                    {a.predictTimeSec2 !== null ? ` · 다음 ${eta(a.predictTimeSec2, a.locationNo2)}` : ''}
                  </div>
                </div>
                {loggedIn && <button className="btn ghost" onClick={() => setForm(a)}>알림</button>}
              </div>
            ))}
          </>
        )}
      </section>
    </>
  );
}
