'use client';
// "어디서 어디로 출퇴근하세요?" 원스톱 루틴 만들기: 출발지(기본: 현재 위치) + 도착지 검색 → 실제 경로 추천 → 1탭 선택 → RoutineBuilder 자동 채움.
import { Fragment, useEffect, useState } from 'react';
import { useTrip } from '@/lib/use-trip.ts';
import { canPrefillRoutine } from '@/lib/trip-routine.ts';
import { resolveTripToRoutine } from '@/lib/resolve-routine.ts';
import type { TripOption } from '@/lib/trip-options.ts';
import type { SetLeg } from '@/lib/routine-set.ts';
import type { Place } from '@/lib/attractions.ts';
import { LINES } from '@/lib/subway.ts';
import { lineName, stationLabel } from '@/lib/station-names.ts';
import { stopLabel } from '@/lib/stop-names-client.ts';
import { useStopNames } from '@/lib/use-stop-names.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import Sheet from '../Sheet.tsx';
import { ChevronRight, MapPin, Navigation, Route, Search, SlidersHorizontal, X } from 'lucide-react';

type Endpoint = { name: string; lng: number; lat: number };
const mins = (s: number) => Math.max(1, Math.round(s / 60));
const secsOf = (o: TripOption) => o.total ?? (o.kind === 'direct' ? o.o.walkIn + o.o.ride + o.o.walkOut : o.timing.total);

export default function RouteRoutineSheet({ onPrefill, onManual, onClose }: {
  onPrefill: (leg: SetLeg) => void;
  onManual: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  useStopNames();
  const geo = useGeo();
  const [from, setFrom] = useState<Endpoint | null>(null);
  const [to, setTo] = useState<Endpoint | null>(null);
  const [editing, setEditing] = useState<'from' | 'to'>('to');
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Default origin to current GPS when available and user hasn't picked one yet.
  useEffect(() => {
    if (!from && geo.pos) setFrom({ name: t('route.myPlace'), lng: geo.pos.lng, lat: geo.pos.lat });
  }, [geo.pos?.lat, geo.pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps -- fill once when GPS lands

  useEffect(() => {
    const query = q.trim();
    if (!query) { setPlaces(null); return; }
    let alive = true;
    const timer = setTimeout(() => {
      const near = geo.pos ? `&near=${geo.pos.lng.toFixed(6)},${geo.pos.lat.toFixed(6)}` : '';
      fetch(`/api/places?q=${encodeURIComponent(query)}&lang=${lang}${near}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (alive) setPlaces((d?.places ?? []).slice(0, 8)); }, () => alive && setPlaces([]));
    }, 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, lang, geo.pos?.lat, geo.pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const trip = useTrip(from, to, null, '08:00');
  const usable = trip.options.filter(canPrefillRoutine).slice(0, 5);

  function pickPlace(p: Place) {
    const ep: Endpoint = { name: p.name, lng: p.lng, lat: p.lat };
    if (editing === 'from') {
      setFrom(ep);
      setEditing('to');
    } else {
      setTo(ep);
    }
    setQ('');
    setPlaces(null);
    setErr(null);
  }

  async function chooseOption(o: TripOption) {
    if (resolving) return;
    setResolving(o.key);
    setErr(null);
    const leg = await resolveTripToRoutine(o);
    setResolving(null);
    if (!leg) { setErr(t('alerts.routeRoutine.resolveFail')); return; }
    onPrefill(leg);
  }

  return (
    <Sheet label={t('alerts.routeRoutine.title')} full onClose={onClose}>
      <div className="qa-wrap">
        <h2>{t('alerts.routeRoutine.title')}</h2>
        <p className="muted">{t('alerts.routeRoutine.sub')}</p>

        <div className="rr-boxes">
          <button type="button" className={`rr-box${editing === 'from' ? ' active' : ''}`} onClick={() => { setEditing('from'); setQ(''); }}>
            <span className="rr-tag from">{t('alerts.routeRoutine.from')}</span>
            <span className="grow ellipsis">{from ? from.name : t('alerts.routeRoutine.pickFrom')}</span>
            {from && <span className="rr-clear" onClick={e => { e.stopPropagation(); setFrom(null); setEditing('from'); }}><X size={14} aria-hidden /></span>}
          </button>
          <button type="button" className={`rr-box${editing === 'to' ? ' active' : ''}`} onClick={() => { setEditing('to'); setQ(''); }}>
            <span className="rr-tag to">{t('alerts.routeRoutine.to')}</span>
            <span className="grow ellipsis">{to ? to.name : t('alerts.routeRoutine.pickTo')}</span>
            {to && <span className="rr-clear" onClick={e => { e.stopPropagation(); setTo(null); setEditing('to'); }}><X size={14} aria-hidden /></span>}
          </button>
        </div>

        <label className="qa-search">
          <Search size={16} aria-hidden />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} enterKeyHint="search"
            placeholder={t(editing === 'from' ? 'alerts.routeRoutine.searchFrom' : 'alerts.routeRoutine.searchTo')}
            aria-label={t(editing === 'from' ? 'alerts.routeRoutine.searchFrom' : 'alerts.routeRoutine.searchTo')} />
        </label>

        {editing === 'from' && !q.trim() && geo.state === 'prompt' && (
          <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={geo.ask}>
            <Navigation size={15} aria-hidden /> {t('alerts.routeRoutine.useMyPos')}
          </button>
        )}

        {q.trim() ? (
          <div className="qa-list">
            {places === null && <div className="skeleton card-skel" />}
            {(places ?? []).map(p => (
              <button key={p.id} type="button" className="qa-place" onClick={() => pickPlace(p)}>
                <span className="qa-ic bus"><MapPin size={16} aria-hidden /></span>
                <span className="grow"><b>{p.name}</b>{p.addr && <small className="muted ellipsis">{p.addr}</small>}</span>
              </button>
            ))}
            {places !== null && !places.length && <p className="muted">{t('alerts.routine.noMatch', { q: q.trim() })}</p>}
          </div>
        ) : from && to ? (
          <div className="qa-sec">
            <div className="qa-sec-h"><Route size={14} aria-hidden /> {t('alerts.routeRoutine.pickWay')}</div>
            {trip.state === 'finding' ? (
              <div className="skeleton card-skel" />
            ) : !usable.length ? (
              <p className="muted">{trip.err ?? t('alerts.routeRoutine.none')}</p>
            ) : (
              <div className="qa-list">
                {usable.map(o => (
                  <button key={o.key} type="button" className="rr-opt" disabled={!!resolving} onClick={() => chooseOption(o)}>
                    <div className="rr-opt-top">
                      <span className="rp-routes">
                        {o.rides.map((r, i) => (
                          <Fragment key={i}>
                            {i > 0 && <span className="rp-sep" aria-hidden>›</span>}
                            {r.board.kind === 'bus'
                              ? <>{(r.routes ?? [{ routeId: r.board.routeId, routeName: r.board.routeName }]).slice(0, 2).map(x => <i key={x.routeId}>{x.routeName}</i>)}</>
                              : <i className="rp-line" style={{ background: r.color }}>{lineName(LINES[r.board.lineId]?.name ?? '', lang)}</i>}
                          </Fragment>
                        ))}
                      </span>
                      <b>{t('route.total', { n: mins(secsOf(o)) })}</b>
                    </div>
                    <div className="rr-opt-sub muted">
                      {o.rides.map(r => r.board.kind === 'bus' ? stopLabel(r.board.stationName) : stationLabel(r.board.name, lang)).join(' → ')}
                      {' → '}
                      {o.rides.at(-1)!.board.kind === 'bus' ? stopLabel(o.rides.at(-1)!.off.name) : stationLabel(o.rides.at(-1)!.off.name, lang)}
                    </div>
                    <span className="rr-opt-go">
                      {resolving === o.key ? t('alerts.saving') : <>{t('alerts.routeRoutine.useThis')} <ChevronRight size={14} aria-hidden /></>}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {err && <p className="error">{err}</p>}

        <div className="rr-foot">
          <button type="button" className="btn ghost block" onClick={onManual}>
            <SlidersHorizontal size={15} aria-hidden /> {t('alerts.routeRoutine.manual')}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
