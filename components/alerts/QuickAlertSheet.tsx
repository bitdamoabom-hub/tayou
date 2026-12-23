'use client';
// 알림 탭 안에서 바로 정류장·역 검색/주변/즐겨찾기 → 노선·방면 선택 → 1탭 1회 알림 또는 상세 알림 생성까지 끝내는 통합 시트.
import { useEffect, useState } from 'react';
import { DEFAULT_STOPS, type Arrival } from '@/lib/alert-logic.ts';
import { canQuickOnceBus } from '@/lib/alert-presets.ts';
import { useFavorites, favLabel, type Favorite } from '@/lib/favorites.ts';
import { useSubwayFavorites, subwayFavLabel, type SubwayFav } from '@/lib/subway-favorites.ts';
import { byDistance, formatDist } from '@/lib/geo.ts';
import { searchCity } from '@/lib/region.ts';
import { useGeo } from '@/lib/use-geo.ts';
import type { SubwayDirection, SubwayLine, SubwayStation } from '@/lib/subway.ts';
import { lineName, stationLabel, stationName } from '@/lib/station-names.ts';
import { stopLabel, stopToward } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { buzz } from '@/lib/haptics.ts';
import { notify } from '@/lib/fav-store.ts';
import { track } from '@/lib/track.ts';
import Sheet from '../Sheet.tsx';
import AlertForm from '../AlertForm.tsx';
import SubwayAlertSheet from '../SubwayAlertSheet.tsx';
import { usePush } from '../usePush.ts';
import type { Station } from '../StationSheet.tsx';
import { Bell, Bus, ChevronLeft, MapPin, Search, Star, TrainFront, Zap } from 'lucide-react';
import Tick from '../Tick.tsx';

type Mode = 'all' | 'bus' | 'subway';
type PickedPlace = { kind: 'bus'; stop: Station } | { kind: 'subway'; name: string; lines?: string[] };

const mins = (sec: number | null, t: ReturnType<typeof useT>) =>
  sec === null ? t('alerts.once.noInfo') : sec < 60 ? t('alerts.once.soon') : t('alerts.min', { n: Math.round(sec / 60) });

export default function QuickAlertSheet({ initialMode = 'all', onClose, onSaved }: {
  initialMode?: Mode; onClose: () => void; onSaved: (msg?: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  useStopNames();
  const geo = useGeo();
  const push = usePush();
  const busFavs = useFavorites() ?? [];
  const subFavs = useSubwayFavorites() ?? [];
  const [mode, setMode] = useState<Mode>(initialMode);
  const [q, setQ] = useState('');
  const [nearBus, setNearBus] = useState<(Station & { dist: number })[]>([]);
  const [nearSub, setNearSub] = useState<(SubwayStation & { dist?: number })[]>([]);
  const [resBus, setResBus] = useState<Station[] | null>(null);
  const [resSub, setResSub] = useState<SubwayStation[] | null>(null);
  const [picked, setPicked] = useState<PickedPlace | null>(null);
  const [busArrs, setBusArrs] = useState<Arrival[] | null>(null);
  const [subLines, setSubLines] = useState<SubwayLine[] | null>(null);
  const [busForm, setBusForm] = useState<{ stop: Station; arrival: Arrival; kind: 'arrival' | 'last' } | null>(null);
  const [subForm, setSubForm] = useState<{ name: string; line: SubwayLine; dir: SubwayDirection } | null>(null);
  const [busyOnce, setBusyOnce] = useState<string | null>(null);

  // Load nearby stops & stations once GPS is available.
  useEffect(() => {
    if (!geo.pos) return;
    let alive = true;
    const at = `${geo.pos.lng},${geo.pos.lat}`;
    Promise.all([
      fetch(`/api/stations?near=${at}&r=600`).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/subway/stations?near=${at}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([b, s]) => {
      if (!alive) return;
      if (b?.stations) setNearBus(byDistance(geo.pos!, b.stations as Station[]).slice(0, 6));
      if (s?.stations) setNearSub((s.stations as (SubwayStation & { dist?: number })[]).slice(0, 4));
    });
    return () => { alive = false; };
  }, [geo.pos?.lat, geo.pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps -- coordinates identify position

  // Debounced live search across bus stops and subway stations.
  const city = searchCity(geo.pos);
  useEffect(() => {
    const query = q.trim();
    if (!query) { setResBus(null); setResSub(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      const wantBus = mode !== 'subway';
      const wantSub = mode !== 'bus';
      Promise.all([
        wantBus ? fetch(`/api/stations/search?q=${encodeURIComponent(query)}${city}`).then(r => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
        wantSub ? fetch(`/api/subway/stations/search?q=${encodeURIComponent(query)}${city}`).then(r => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
      ]).then(([b, s]) => {
        if (!alive) return;
        setResBus(wantBus ? (b?.stations ?? []).slice(0, 10) : []);
        setResSub(wantSub ? (s?.stations ?? []).slice(0, 8) : []);
      });
    }, 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, mode, city]);

  // Load live arrivals for the selected stop or station.
  useEffect(() => {
    setBusArrs(null); setSubLines(null);
    if (!picked) return;
    let alive = true;
    if (picked.kind === 'bus') {
      fetch(`/api/stations/${picked.stop.region}/${picked.stop.id}/arrivals`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (alive) setBusArrs(d?.arrivals ?? []); }, () => alive && setBusArrs([]));
    } else {
      fetch(`/api/subway/arrivals?name=${encodeURIComponent(picked.name)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (alive) setSubLines(d?.lines ?? []); }, () => alive && setSubLines([]));
    }
    return () => { alive = false; };
  }, [picked]);

  async function quickOnceBus(stop: Station, a: Arrival) {
    const key = `${a.routeId}-${a.staOrder}`;
    if (busyOnce) return;
    setBusyOnce(key);
    if (push.state === 'off') await push.enable();
    const r = await fetch('/api/alerts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ once: true, region: stop.region, stationId: stop.id, stationName: stop.name,
        routeId: a.routeId, routeName: a.routeName, staOrder: a.staOrder, threshold: DEFAULT_STOPS }),
    }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusyOnce(null);
    if (r?.ok) {
      track('alert_create', { mode: 'bus', kind: 'once' });
      buzz();
      onSaved(t('alerts.once.savedStops', { name: a.routeName, n: DEFAULT_STOPS, time: d?.endTime ?? '' }));
      return;
    }
    notify(d?.error ?? t('alerts.err.createRetry'));
  }

  if (subForm) {
    return (
      <SubwayAlertSheet
        name={subForm.name} line={subForm.line} dir={subForm.dir} kind="arrival" walkMin={null}
        onClose={() => setSubForm(null)}
        onSaved={say => { buzz(); onSaved(say); }}
      />
    );
  }

  const searching = q.trim().length > 0;
  const showBus = mode !== 'subway';
  const showSub = mode !== 'bus';

  return (
    <Sheet label={t('alerts.quickAdd.title')} full onClose={onClose}>
      {busForm ? (
        <AlertForm
          station={busForm.stop} arrival={busForm.arrival} kind={busForm.kind}
          onCancel={() => setBusForm(null)}
          onSaved={() => { buzz(); onSaved(); }}
        />
      ) : picked ? (
        <div className="qa-wrap">
          <button type="button" className="title-btn ak-back" onClick={() => setPicked(null)}>
            <ChevronLeft size={16} aria-hidden /> {t('alerts.kind.back')}
          </button>
          <h2>{picked.kind === 'bus' ? stopLabel(picked.stop.name) : stationLabel(picked.name, lang)}</h2>
          <p className="muted">{t(picked.kind === 'bus' ? 'alerts.quickAdd.pickBus' : 'alerts.quickAdd.pickSub')}</p>

          {picked.kind === 'bus' ? (
            busArrs === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} />
              : !busArrs.length ? <p className="muted" style={{ marginTop: 12 }}>{t('alerts.once.none')}</p>
              : (
                <div className="qa-list">
                  {[...busArrs].sort((a, b) => (a.predictTimeSec1 ?? Infinity) - (b.predictTimeSec1 ?? Infinity)).map(a => {
                    const key = `${a.routeId}-${a.staOrder}`;
                    return (
                      <div key={key} className="qa-bus-row">
                        <div className="qa-bus-info">
                          <span className="route">{a.routeName}</span>
                          <span className="grow">
                            <b><Tick>{mins(a.predictTimeSec1, t)}</Tick></b>
                            <small className="muted">{t('alerts.toward', { name: stopLabel(a.routeDestName) })}</small>
                          </span>
                        </div>
                        <div className="qa-bus-acts">
                          {canQuickOnceBus(a.locationNo1, a.predictTimeSec1) && (
                            <button type="button" className="pill tap-pill on" disabled={busyOnce === key} onClick={() => quickOnceBus(picked.stop, a)}>
                              <Zap size={13} aria-hidden /> {t('alerts.quickAdd.onceBtn')}
                            </button>
                          )}
                          <button type="button" className="pill tap-pill" onClick={() => setBusForm({ stop: picked.stop, arrival: a, kind: 'arrival' })}>
                            <Bell size={13} aria-hidden /> {t('alerts.quickAdd.repeatBtn')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
          ) : (
            subLines === null ? <div className="skeleton card-skel" style={{ marginTop: 12 }} />
              : !subLines.length ? <p className="muted" style={{ marginTop: 12 }}>{t('alerts.routine.loadFail')}</p>
              : (
                <div className="qa-list">
                  {subLines.filter(l => !l.noAlerts).flatMap(l => l.directions.map(d => (
                    <button key={`${l.id}-${d.updn}`} type="button" className="qa-place" onClick={() => setSubForm({ name: picked.name, line: l, dir: d })}>
                      <span className="qa-line-dot" style={{ background: l.color }} />
                      <span className="grow">
                        <b>{lineName(l.name, lang)}</b>
                        <small className="muted">{t('alerts.toward', { name: stationName(d.heading, lang) })}</small>
                      </span>
                      <span className="pill tap-pill on"><Bell size={13} aria-hidden /> {t('alerts.quickAdd.setBtn')}</span>
                    </button>
                  )))}
                </div>
              )
          )}
        </div>
      ) : (
        <div className="qa-wrap">
          <h2>{t('alerts.quickAdd.title')}</h2>
          <p className="muted">{t('alerts.quickAdd.sub')}</p>

          <div className="seg" style={{ marginTop: 12 }} role="tablist" aria-label={t('alerts.stopStation')}>
            {(['all', 'bus', 'subway'] as const).map(m => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}>
                {t(m === 'all' ? 'alerts.quickAdd.all' : m === 'bus' ? 'alerts.bus' : 'alerts.subway')}
              </button>
            ))}
          </div>

          <label className="qa-search">
            <Search size={16} aria-hidden />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} enterKeyHint="search"
              placeholder={t('alerts.quickAdd.placeholder')} aria-label={t('alerts.quickAdd.placeholder')} />
          </label>

          {searching ? (
            <div className="qa-list">
              {resBus === null && resSub === null && <div className="skeleton card-skel" />}
              {showSub && (resSub ?? []).map(s => (
                <button key={`rs-${s.name}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'subway', name: s.name, lines: s.lines })}>
                  <span className="qa-ic sub"><TrainFront size={17} aria-hidden /></span>
                  <span className="grow"><b>{stationLabel(s.name, lang)}</b><small className="muted">{s.lines?.map(l => lineName(l, lang)).join(' · ')}</small></span>
                </button>
              ))}
              {showBus && (resBus ?? []).map(s => (
                <button key={`rb-${s.region}:${s.id}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'bus', stop: s })}>
                  <span className="qa-ic bus"><Bus size={17} aria-hidden /></span>
                  <span className="grow">
                    <b>{stopLabel(s.name)}</b>
                    <small className="muted">{[s.toward && t('alerts.toward', { name: stopToward(s)! }), s.mobile_no?.trim()].filter(Boolean).join(' · ') || t('alerts.stop')}</small>
                  </span>
                </button>
              ))}
              {(resBus !== null || resSub !== null) && (!showBus || !(resBus?.length)) && (!showSub || !(resSub?.length)) && (
                <p className="muted" style={{ marginTop: 12 }}>{t('alerts.routine.noMatch', { q: q.trim() })}</p>
              )}
            </div>
          ) : (
            <>
              {((showBus && busFavs.length > 0) || (showSub && subFavs.length > 0)) && (
                <div className="qa-sec">
                  <div className="qa-sec-h"><Star size={14} aria-hidden /> {t('alerts.quickAdd.favs')}</div>
                  <div className="qa-list">
                    {showSub && subFavs.map((f: SubwayFav) => (
                      <button key={`fs-${f.name}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'subway', name: f.name, lines: f.lines })}>
                        <span className="qa-ic sub"><TrainFront size={17} aria-hidden /></span>
                        <span className="grow"><b>{subwayFavLabel(f)}</b><small className="muted">{f.lines?.map(l => lineName(l, lang)).join(' · ')}</small></span>
                      </button>
                    ))}
                    {showBus && busFavs.map((f: Favorite) => (
                      <button key={`fb-${f.region}:${f.id}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'bus', stop: f })}>
                        <span className="qa-ic bus"><Bus size={17} aria-hidden /></span>
                        <span className="grow">
                          <b>{favLabel(f)}</b>
                          <small className="muted">{[f.toward && t('alerts.toward', { name: stopToward(f)! }), f.mobile_no?.trim()].filter(Boolean).join(' · ') || stopLabel(f.name)}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="qa-sec">
                <div className="qa-sec-h"><MapPin size={14} aria-hidden /> {t('alerts.quickAdd.near')}</div>
                {geo.state === 'prompt' ? (
                  <button type="button" className="btn ghost block" onClick={geo.ask}>
                    <MapPin size={15} aria-hidden /> {t('alerts.quickAdd.askGeo')}
                  </button>
                ) : (
                  <div className="qa-list">
                    {showSub && nearSub.map(s => (
                      <button key={`ns-${s.name}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'subway', name: s.name, lines: s.lines })}>
                        <span className="qa-ic sub"><TrainFront size={17} aria-hidden /></span>
                        <span className="grow"><b>{stationLabel(s.name, lang)}</b><small className="muted">{s.lines?.map(l => lineName(l, lang)).join(' · ')}{s.dist != null ? ` · ${formatDist(s.dist)}` : ''}</small></span>
                      </button>
                    ))}
                    {showBus && nearBus.map(s => (
                      <button key={`nb-${s.region}:${s.id}`} type="button" className="qa-place" onClick={() => setPicked({ kind: 'bus', stop: s })}>
                        <span className="qa-ic bus"><Bus size={17} aria-hidden /></span>
                        <span className="grow">
                          <b>{stopLabel(s.name)}</b>
                          <small className="muted">{[s.toward && t('alerts.toward', { name: stopToward(s)! }), formatDist(s.dist)].filter(Boolean).join(' · ')}</small>
                        </span>
                      </button>
                    ))}
                    {!nearBus.length && !nearSub.length && <p className="muted">{t('alerts.quickAdd.nearEmpty')}</p>}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
