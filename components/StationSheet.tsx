'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_STOPS, type Arrival } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import AlertForm from './AlertForm.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import Sheet, { goFromSheet } from './Sheet.tsx';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import { usePlace } from './PlaceTicker.tsx';
import { usePush } from './usePush.ts';
import { sameStop, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { stopHref } from '@/lib/my-bus.ts';
import { saveSeen } from '@/lib/seen.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { track } from '@/lib/track.ts';
import { Bell, CalendarDays, ChevronLeft, MapPin, Megaphone, Moon, Navigation, Zap } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';
import type { Key, Tr } from '@/lib/i18n/index.ts';
import { stopKo, stopLabel, stopTitle, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import Tick from './Tick.tsx';
import type { Region } from '@/lib/region.ts';

export type Station = { region: Region; id: string; name: string; mobile_no: string | null; lng: number; lat: number;
  heading?: number | null; toward?: string | null }; // which way buses leave (map lists only)

const mins = (t: Tr, sec: number) => (sec < 60 ? t('bus.soon') : t('bus.min', { n: Math.round(sec / 60) }));
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

/** onDirections: the 지도 tab (2026-11-29 시안 B: the stop sheet is that stop's detail panel there) and 외출 홈. close: a short walk away,
 *  so the button says 위치 보기, not 길찾기 (12-04, user). */
export default function StationSheet({ station, onClose, onDirections, close }: { station: Station; onClose: () => void; onDirections?: () => void; close?: boolean }) {
  const t = useT();
  const router = useRouter();
  useStopNames();
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0); // when the shown arrivals were true (fetched − server age): a failed refresh keeps them
  const now = useNow(10_000), left = (sec: number) => secLeft(sec, at, now);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [quickFor, setQuickFor] = useState<Arrival | null>(null); // 1-tap choice sheet
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last'; initialOnce?: boolean } | null>(null);
  const [story, setStory] = useState(false); // 정류장 이야기 바로 보기 (즐겨찾기 없이도 열람·제보)
  const [reporting, setReporting] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [onceBusy, setOnceBusy] = useState(false);
  const push = usePush();
  const fav = !!useFavorites()?.some(f => sameStop(f, station));
  const placeKey = `bus_stop:${station.region}:${station.id}`;
  const place = usePlace(placeKey); // 길 위 제보·이야기 counts
  const news = (place.groups?.length ?? 0) + (place.posts?.length ?? 0);

  useEffect(() => saveSeen({ key: `stop:${station.region}:${station.id}`, kind: 'stop', name: station.name, href: stopHref(station) }), [station.region, station.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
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

  function tapAlert(a: Arrival) {
    if (loggedIn === false) return requestLogin(t('alerts.login.why'));
    setQuickFor(a);
  }

  async function quickOnce(a: Arrival) {
    if (onceBusy) return;
    setOnceBusy(true);
    if (push.state === 'off') await push.enable();
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: station.region, stationId: station.id, stationName: station.name,
        routeId: a.routeId, routeName: a.routeName, staOrder: a.staOrder, threshold: DEFAULT_STOPS }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setOnceBusy(false);
    setQuickFor(null);
    if (r?.ok) {
      track('alert_create', { mode: 'bus', kind: 'once' });
      buzz();
      setSavedMsg(t('alerts.once.savedStops', { name: a.routeName, n: DEFAULT_STOPS, time: d?.endTime ?? '' }));
      return;
    }
    if (r?.status === 401) return requestLogin(t('alerts.login.why'));
    notify(d?.error ?? t('alerts.err.createRetry'));
  }

  return (
    <>
    <Sheet label={t('bus.sheet.label', { name: stopTitle(station) })} onClose={onClose} full={!!form || story}>
      {form ? (
        <AlertForm station={station} arrival={form.arrival} kind={form.kind} initialOnce={form.initialOnce}
          onCancel={() => setForm(null)} onSaved={() => { setForm(null); setSavedMsg(t('bus.sheet.savedOk')); buzz(); }} />
      ) : story ? (
        <div className="st-story">
          <div className="st-story-head">
            <button type="button" className="link-btn ts-back" onClick={() => setStory(false)}><ChevronLeft size={16} aria-hidden /> {stopTitle(station)}</button>
            <button type="button" className="btn ghost" onClick={() => setReporting(true)}><Megaphone size={15} aria-hidden /> {t('bus.report')}</button>
          </div>
          <div className="section-title"><span>{t('bus.my.nowHour')}</span></div>
          {place.groups ? <ReportList groups={place.groups} targets={targets} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
          <div className="section-title"><span>{t('bus.my.stories')}{place.posts?.length ? ` · ${place.posts.length}` : ''}</span></div>
          {place.posts ? <PostList posts={place.posts} showPlace={false} /> : <div className="skeleton card-skel" />}
        </div>
      ) : (
        <>
          <div className="sheet-head">
            <div className="grow">
              <h2>{stopTitle(station)}</h2>
              <div className="muted">
                {stopKo(station) ? `${stopKo(station)} · ` : ''}{station.toward ? `${t('bus.dir', { dir: stopToward(station)! })} · ` : ''}{t(`bus.region.${station.region}`)}{station.mobile_no ? ` · ${t('bus.sheet.stopNo', { no: station.mobile_no.trim() })}` : ''}
              </div>
            </div>
            {onDirections && <button className="star" onClick={onDirections}>{close ? <MapPin size={14} aria-hidden /> : <Navigation size={14} aria-hidden />} {t(close ? 'bus.sheet.where' : 'route.directions')}</button>}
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
          {savedMsg && <div className="banner" style={{ marginTop: 12 }}>{savedMsg} · <a href="/alerts"><b>{t('bus.sheet.madeLink')}</b></a></div>}
          {error && !arrivals && <p className="error">{t(error as Key)}</p>}
          {error && arrivals && staleLabel(at, Date.now(), t) && <p className="muted">{staleLabel(at, Date.now(), t)}</p>}
          {!arrivals && !error && <div aria-label={t('bus.loading')}>{[0, 1, 2].map(i => <div key={i} className="skeleton row-skel" />)}</div>}
          {arrivals?.length === 0 && <p className="muted">{t('bus.noBuses')}</p>}
          {arrivals && [...arrivals].sort((a, b) => order(a) - order(b)).map(a => (
            <div className="row" key={`${a.routeId}-${a.staOrder}`}>
              <button className="row-main" onPointerDown={() => router.prefetch(stopHref(station, a))} onClick={() => goFromSheet(router, stopHref(station, a))} aria-label={t('bus.whereLabel', { route: a.routeName })}>
              <div className="route">{a.routeName}</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="eta">
                  {a.predictTimeSec1 === null ? <span className="muted">{t('bus.sheet.noArrival')}</span> : <Tick>{mins(t, left(a.predictTimeSec1))}</Tick>}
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
              <button className="btn ghost tap" onClick={() => tapAlert(a)} aria-label={t('bus.sheet.alertLabel', { route: a.routeName })}><Bell size={14} aria-hidden /> {t('bus.sheet.alert')}</button>
            </div>
          ))}
        </>
      )}
    </Sheet>
    {quickFor && (
      <AlertKindSheet
        label={t('alerts.kind.title')}
        title={t('alerts.busNo', { n: quickFor.routeName })}
        sub={`${stopTitle(station)} · ${t('alerts.toward', { name: stopLabel(quickFor.routeDestName) })}`}
        options={[
          ...(canQuickOnceBus(quickFor.locationNo1, quickFor.predictTimeSec1)
            ? [{ key: 'quick-once', icon: Zap, title: t('alerts.quick.onceTitle', { n: DEFAULT_STOPS }), sub: t('alerts.quick.onceSub') }]
            : []),
          { key: 'daily', icon: CalendarDays, title: t('alerts.kind.daily'), sub: t('alerts.kind.dailySub') },
          { key: 'last', icon: Moon, title: t('alerts.kind.last'), sub: t('alerts.kind.lastSub') },
        ]}
        onPick={k => {
          const a = quickFor;
          if (k === 'quick-once') { quickOnce(a); return; }
          setQuickFor(null);
          setForm({ arrival: a, kind: k === 'last' ? 'last' : 'arrival' });
        }}
        onClose={() => setQuickFor(null)}
      />
    )}
    {reporting && (
      <ReportSheet place={placeKey} placeName={stopTitle(station)} mode="bus" targets={targets}
        onClose={() => setReporting(false)} onSaved={() => { setReporting(false); place.reload(true); setStory(true); }} />
    )}
    </>
  );
}
