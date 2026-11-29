'use client';
import { useEffect, useState } from 'react';
import type { Arrival } from '@/lib/alert-logic.ts';
import AlertForm from './AlertForm.tsx';
import BusView from './BusView.tsx';
import Sheet from './Sheet.tsx';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import { usePlace } from './PlaceTicker.tsx';
import { sameStop, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { buzz } from '@/lib/haptics.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { Bell, ChevronLeft, Megaphone, Navigation } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key, Tr } from '@/lib/i18n/index.ts';
import { stopKo, stopLabel, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';

export type Station = { region: 'gg' | 'seoul'; id: string; name: string; mobile_no: string | null; lng: number; lat: number;
  heading?: number | null; toward?: string | null }; // which way buses leave (map lists only)

const mins = (t: Tr, sec: number) => (sec < 60 ? t('bus.soon') : t('bus.min', { n: Math.round(sec / 60) }));
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

/** onDirections: only the 지도 tab passes it (2026-11-29 시안 B) — the stop sheet is that stop's detail panel there. */
export default function StationSheet({ station, onClose, onDirections }: { station: Station; onClose: () => void; onDirections?: () => void }) {
  const t = useT();
  useStopNames();
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0); // when the shown arrivals were true (fetched − server age): a failed refresh keeps them
  const now = useNow(10_000), left = (sec: number) => secLeft(sec, at, now);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [form, setForm] = useState<Arrival | null>(null);
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [story, setStory] = useState(false); // 정류장 이야기 바로 보기 (즐겨찾기 없이도 열람·제보)
  const [reporting, setReporting] = useState(false);
  const [saved, setSaved] = useState(false);
  const fav = !!useFavorites()?.some(f => sameStop(f, station));
  const placeKey = `bus_stop:${station.region}:${station.id}`;
  const place = usePlace(placeKey); // 길 위 제보·이야기 counts
  const news = (place.groups?.length ?? 0) + (place.posts?.length ?? 0);

  useEffect(() => {
    let alive = true;
    const stop = pollVisible(async () => { // every 30 s while open and visible, 60 s when every bus is 5+ min away
      const r = await fetch(`/api/stations/${station.region}/${station.id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setError(d?.error === 'quota' ? 'err.arrQuota' : 'bus.err.arrivals'); return 30_000; }
      setArrivals(d.arrivals); setError(null); setAt(dataTime(Date.now(), d.age));
      return arrivalPollMs(d.arrivals);
    });
    fetch('/api/me').then(r => r.json()).then(d => alive && setLoggedIn(!!d.user)).catch(() => alive && setLoggedIn(false));
    return () => { alive = false; stop(); };
  }, [station.region, station.id]);

  const targets = (arrivals ?? []).map(a => ({ id: String(a.routeId), name: a.routeName }));

  return (
    <>
    <Sheet label={t('bus.sheet.label', { name: stopTitle(station) })} onClose={onClose} full={!!form || !!bus || story}>
      {form ? (
        <AlertForm station={station} arrival={form} onCancel={() => setForm(null)} onSaved={() => { setForm(null); setBus(null); setSaved(true); }} />
      ) : bus ? (
        <BusView target={{ routeId: String(bus.routeId), routeName: bus.routeName, dest: bus.routeDestName, stationId: station.id, staOrder: bus.staOrder, plate: bus.plateNo1, region: station.region, stopName: station.name }}
          onBack={() => setBus(null)} onAlert={loggedIn ? () => setForm(bus) : undefined} />
      ) : story ? (
        <div className="st-story">
          <div className="st-story-head">
            <button type="button" className="link-btn ts-back" onClick={() => setStory(false)}><ChevronLeft size={16} aria-hidden /> {stopTitle(station)}</button>
            <button type="button" className="btn ghost" onClick={() => setReporting(true)}><Megaphone size={15} aria-hidden /> {t('bus.report')}</button>
          </div>
          <div className="section-title"><span>{t('bus.my.nowHour')}</span></div>
          {place.groups ? <ReportList groups={place.groups} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
          <div className="section-title"><span>{t('bus.my.stories')}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span></div>
          {place.posts ? <PostList posts={place.posts} showPlace={false} /> : <div className="skeleton card-skel" />}
        </div>
      ) : (
        <>
          <div className="sheet-head">
            <div className="grow">
              <h2>{stopTitle(station)}</h2>
              <div className="muted">
                {stopKo(station) ? `${stopKo(station)} · ` : ''}{station.toward ? `${t('bus.dir', { dir: stopToward(station)! })} · ` : ''}{t(station.region === 'seoul' ? 'bus.seoul' : 'bus.gyeonggi')}{station.mobile_no ? ` · ${t('bus.sheet.stopNo', { no: station.mobile_no.trim() })}` : ''}
              </div>
            </div>
            {onDirections && <button className="star" onClick={onDirections}><Navigation size={14} aria-hidden /> {t('route.directions')}</button>}
            <button className="star" aria-pressed={fav} onClick={() => { toggleFavorite(station); buzz(); }}>{t(fav ? 'bus.sheet.saved' : 'bus.sheet.fav')}</button>
          </div>
          <div className="st-story-bar">
            {news > 0 ? (
              <button type="button" className="cm-hint grow" onClick={() => setStory(true)}>
                <Megaphone size={15} aria-hidden /><span>{[place.groups?.length ? t('bus.sheet.reports', { n: place.groups.length }) : null, place.posts?.length ? t('bus.sheet.stories', { n: place.posts.length }) : null].filter(Boolean).join(' · ')}</span>
                <span className="me2">{t('bus.sheet.see')}</span>
              </button>
            ) : (
              <button type="button" className="cm-hint grow" onClick={() => setReporting(true)}>
                <Megaphone size={15} aria-hidden /><span>{t('bus.report')}</span>
              </button>
            )}
          </div>
          {saved && <div className="banner" style={{ marginTop: 12 }}>{t('bus.sheet.madePre')}<a href="/alerts"><b>{t('bus.sheet.madeLink')}</b></a>{t('bus.sheet.madePost')}</div>}
          {loggedIn === false && (
            <div className="banner" style={{ marginTop: 12 }}>{t('bus.sheet.loginPre')}<a href="/login?go=1"><b>{t('bus.sheet.loginLink')}</b></a>{t('bus.sheet.loginPost')}</div>
          )}
          {error && !arrivals && <p className="error">{t(error as Key)}</p>}
          {error && arrivals && staleLabel(at, Date.now(), t) && <p className="muted">{staleLabel(at, Date.now(), t)}</p>}
          {!arrivals && !error && <div aria-label={t('bus.loading')}>{[0, 1, 2].map(i => <div key={i} className="skeleton row-skel" />)}</div>}
          {arrivals?.length === 0 && <p className="muted">{t('bus.noBuses')}</p>}
          {arrivals && [...arrivals].sort((a, b) => order(a) - order(b)).map(a => (
            <div className="row" key={`${a.routeId}-${a.staOrder}`}>
              <button className="row-main" onClick={() => setBus(a)} aria-label={t('bus.whereLabel', { route: a.routeName })}>
              <div className="route">{a.routeName}</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="eta">
                  {a.predictTimeSec1 === null ? <span className="muted">{t('bus.sheet.noArrival')}</span> : mins(t, left(a.predictTimeSec1))}
                  {a.locationNo1 !== null && <span className="muted"> · {t('bus.sheet.nth', { n: a.locationNo1 })}</span>}
                </div>
                <div className="muted ellipsis">
                  {t('bus.dir', { dir: stopLabel(a.routeDestName) })}
                  {a.predictTimeSec2 !== null ? ` · ${t('bus.next', { time: mins(t, left(a.predictTimeSec2)) })}` : ''}
                  {a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? ` · ${t('bus.sheet.seats', { n: a.remainSeatCnt1 })}` : ''}
                </div>
              </div>
              <span className="chev" aria-hidden>›</span>
              </button>
              {loggedIn && <button className="btn ghost tap" onClick={() => setForm(a)} aria-label={t('bus.sheet.alertLabel', { route: a.routeName })}><Bell size={14} aria-hidden /> {t('bus.sheet.alert')}</button>}
            </div>
          ))}
        </>
      )}
    </Sheet>
    {reporting && (
      <ReportSheet place={placeKey} placeName={stopTitle(station)} mode="bus" targets={targets}
        onClose={() => setReporting(false)} onSaved={() => { setReporting(false); place.reload(true); setStory(true); }} />
    )}
    </>
  );
}
