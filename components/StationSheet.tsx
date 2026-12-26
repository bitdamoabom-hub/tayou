'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_STOPS, type Arrival } from '@/lib/alert-logic.ts';
import { onWay } from '@/lib/city.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import AlertForm from './AlertForm.tsx';
import AlertKindSheet from './AlertKindSheet.tsx';
import { CitySheet, RoadLine } from './CityInfo.tsx';
import Sheet, { goFromSheet } from './Sheet.tsx';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import { usePlace } from './PlaceTicker.tsx';
import { usePush } from './usePush.ts';
import { sameStop, toggleFavorite, useFavorites } from '@/lib/favorites.ts';
import { notify, requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { stopHref } from '@/lib/my-bus.ts';
import { routeParts, type Tone } from '@/lib/near-stops.ts';
import { saveSeen } from '@/lib/seen.ts';
import { arrivalPollMs, lateOnce, pollVisible } from '@/lib/poll.ts';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import { useRoad } from '@/lib/use-city.ts';
import { track } from '@/lib/track.ts';
import { Bell, CalendarDays, ChevronLeft, MapPin, Megaphone, Moon, Navigation, Star, Zap } from 'lucide-react';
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
const KINDS: Tone[] = ['red', 'blue', 'green'];
const kindOf = (a: Arrival): Tone => a.tone ?? 'blue';

/** Like the sign at the stop: its name on top, the buses under it by kind. Design: docs/design/station-sheet-samples-2026-12-24 (4. 정류장 표지판).
 *  onDirections: the 지도 tab (2026-11-29 시안 B: the stop sheet is that stop's detail panel there) and 외출 홈. close: a short walk away,
 *  so the button says 위치 보기, not 길찾기 (12-04, user). */
export default function StationSheet({ station, onClose, onDirections, close }: { station: Station; onClose: () => void; onDirections?: () => void; close?: boolean }) {
  const t = useT();
  const router = useRouter();
  useStopNames();
  const [arrivals, setArrivals] = useState<Arrival[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0); // when the shown arrivals were true (fetched − server age): a failed refresh keeps them
  const now = useNow(10_000), left = (sec: number) => secLeft(sec, at, now);
  const road = useRoad(station.region === 'seoul' ? [station.id] : [], false), [roadOpen, setRoadOpen] = useState(false); // as on the home
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [quickFor, setQuickFor] = useState<Arrival | null>(null); // 1-tap choice sheet
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last'; initialOnce?: boolean } | null>(null);
  const [story, setStory] = useState(false); // 정류장 이야기 바로 보기 (즐겨찾기 없이도 열람·제보)
  const [reporting, setReporting] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [onceBusy, setOnceBusy] = useState(false);
  const [kind, setKind] = useState<Tone | null>(null); // null = every kind
  const push = usePush();
  const fav = !!useFavorites()?.some(f => sameStop(f, station));
  const placeKey = `bus_stop:${station.region}:${station.id}`;
  const place = usePlace(placeKey); // 길 위 제보·이야기 counts
  const news = (place.groups?.length ?? 0) + (place.posts?.length ?? 0);

  useEffect(() => saveSeen({ key: `stop:${station.region}:${station.id}`, kind: 'stop', name: station.name, href: stopHref(station) }), [station.region, station.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
  useEffect(() => {
    let alive = true;
    const pace = lateOnce();
    const stop = pollVisible(async () => { // every 30 s while open and visible, 60 s when every bus is 5+ min away
      const r = await fetch(`/api/stations/${station.region}/${station.id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setError(d?.error === 'quota' ? 'err.arrQuota' : 'bus.err.arrivals'); return 30_000; }
      setArrivals(d.arrivals); setError(null); setAt(dataTime(Date.now(), d.age));
      return pace(d.late, arrivalPollMs(d.arrivals));
    });
    fetch('/api/me').then(r => r.json()).then(d => alive && setLoggedIn(!!d.user)).catch(() => alive && setLoggedIn(false));
    return () => { alive = false; stop(); };
  }, [station.region, station.id]);

  const sorted = [...(arrivals ?? [])].sort((a, b) => order(a) - order(b));
  const live = sorted.filter(a => a.predictTimeSec1 !== null || a.locationNo1 !== null), off = sorted.filter(a => !live.includes(a));
  const groups = KINDS.map(k => ({ k, name: t(`bus.sheet.kind.${station.region}.${k}`), list: live.filter(a => kindOf(a) === k) })).filter(g => g.list.length);
  const only = groups.some(g => g.k === kind) ? kind : null; // the picked kind's last bus may be gone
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
          <div className="ss-top">
            <div className="ss-hd" data-sheet-grab>
              <div className="ss-name">
                <h2>{stopTitle(station)}</h2>
                <button type="button" className="sw-ib" aria-pressed={fav} aria-label={t('bus.my.fav')} onClick={() => { toggleFavorite(station); buzz(); }}><Star size={22} strokeWidth={1.75} aria-hidden /></button>
              </div>
              <div className="ss-sub">
                <p>
                  {stopKo(station) && <span>{stopKo(station)}</span>}
                  {station.toward && <span>{t('bus.dir', { dir: stopToward(station)! })}</span>}
                  <span>{t(`bus.region.${station.region}`)}{station.mobile_no ? ` · ${t('bus.sheet.stopNo', { no: station.mobile_no.trim() })}` : ''}</span>
                </p>
                {onDirections && <button type="button" onClick={onDirections}>{close ? <MapPin size={16} aria-hidden /> : <Navigation size={16} aria-hidden />} {t(close ? 'bus.sheet.where' : 'route.directions')}</button>}
                <button type="button" onClick={() => setReporting(true)}><Megaphone size={16} aria-hidden /> {t('bus.report')}</button>
              </div>
            </div>
            {groups.length > 1 && (
              <div className="ss-kinds" role="group" aria-label={t('bus.sheet.kinds')}>
                <button type="button" aria-pressed={!only} onClick={() => setKind(null)}>{t('bus.sheet.all', { n: live.length })}</button>
                {groups.map(g => <button key={g.k} type="button" className={g.k} aria-pressed={g.k === only} onClick={() => setKind(g.k)}>{g.name} {g.list.length}</button>)}
              </div>
            )}
          </div>
          <RoadLine near={road?.near} now={now} onOpen={() => setRoadOpen(true)} />
          {savedMsg && <div className="banner" style={{ marginTop: 12 }}>{savedMsg} · <a href="/alerts"><b>{t('bus.sheet.madeLink')}</b></a></div>}
          {news > 0 && (
            <button type="button" className="cm-hint ss-news" onClick={() => setStory(true)}>
              <Megaphone size={16} aria-hidden /><span>{[place.groups?.length ? t('bus.sheet.reports', { n: place.groups.length }) : null, place.posts?.length ? t('bus.sheet.stories', { n: place.posts.length }) : null].filter(Boolean).join(' · ')}</span>
              <span className="me2">{t('bus.sheet.see')}</span>
            </button>
          )}
          {error && !arrivals && <div className="ss-msg" role="alert"><b>{t(error as Key)}</b>{error === 'bus.err.arrivals' && <span>{t('bus.sheet.retry')}</span>}</div>}
          {error && arrivals && staleLabel(at, Date.now(), t) && <p className="ss-old">{staleLabel(at, Date.now(), t)}</p>}
          {!arrivals && !error && <div aria-label={t('bus.loading')}>{[0, 1, 2, 3].map(i => <div key={i} className="skeleton row-skel" />)}</div>}
          {arrivals?.length === 0 && <p className="ss-msg">{t('bus.noBuses')}</p>}
          {groups.filter(g => !only || g.k === only).map(g => (
            <section key={g.k} className={`ss-kind ${g.k}`}>
              <h3>{g.name}</h3>
              {g.list.map(a => {
                const [full, town] = routeParts(a.routeName), [no, note] = full.split(/(?=\()/), soon = a.predictTimeSec1 !== null && left(a.predictTimeSec1) < 60;
                const mark = a.detour ? t('home.near.detour') : onWay(road?.ahead[station.id]?.[a.routeId], a.locationNo1, t);
                return (
                  <div className="ss-row" key={`${a.routeId}-${a.staOrder}`}>
                    <button type="button" className="ss-go" onPointerDown={() => router.prefetch(stopHref(station, a))} onClick={() => goFromSheet(router, stopHref(station, a))} aria-label={t('bus.whereLabel', { route: a.routeName })}>
                      <b className={no.length > 5 ? 'long' : undefined}>{no}{(note || town) && <small>{[note, town].filter(Boolean).join(' ')}</small>}</b>
                      <span className="ss-to">
                        <em className="ellipsis">{stopLabel(a.routeDestName)}</em>
                        <small>{[a.locationNo1 ? t('bus.stopsAway', { n: a.locationNo1 }) : null, a.predictTimeSec2 !== null ? t('bus.next', { time: mins(t, left(a.predictTimeSec2)) }) : null].filter(Boolean).join(', ')}</small>
                      </span>
                      {a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? <span className="ss-seat">{a.remainSeatCnt1}<small>{t('bus.sheet.seat')}</small></span> : <span />}
                      <strong className={soon ? 'w' : undefined}>{a.predictTimeSec1 === null ? <span className="muted">{t('bus.noInfo')}</span> : <><Tick>{mins(t, left(a.predictTimeSec1))}</Tick>{mark && <small>{mark}</small>}</>}</strong>
                    </button>
                    <button type="button" className="sw-ib" onClick={() => tapAlert(a)} aria-label={t('bus.sheet.alertLabel', { route: a.routeName })}><Bell size={20} strokeWidth={1.75} aria-hidden /></button>
                  </div>
                );
              })}
            </section>
          ))}
          {!only && off.length > 0 && (
            <div className="ss-off">
              <p>{t('bus.sheet.offNow')}</p>
              {off.map(a => <button key={`${a.routeId}-${a.staOrder}`} type="button" className={kindOf(a)} onPointerDown={() => router.prefetch(stopHref(station, a))} onClick={() => goFromSheet(router, stopHref(station, a))} aria-label={t('bus.whereLabel', { route: a.routeName })}>{a.routeName}</button>)}
            </div>
          )}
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
    {roadOpen && road && <CitySheet city={{ place: null, near: road.near, onTheWay: [] }} bus onClose={() => setRoadOpen(false)} />}
    {reporting && (
      <ReportSheet place={placeKey} placeName={stopTitle(station)} mode="bus" targets={targets}
        onClose={() => setReporting(false)} onSaved={() => { setReporting(false); place.reload(true); setStory(true); }} />
    )}
    </>
  );
}
