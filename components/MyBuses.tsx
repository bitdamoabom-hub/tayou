'use client';
import { useEffect, useState } from 'react';
import { staleLabel } from '@/lib/stale.ts';
import Link from 'next/link';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { useFavorites, useLocalFavoriteCount, sameStop, renameFavorite, favLabel, togglePin, setWalkMin, toggleFavorite, type Favorite } from '@/lib/favorites.ts';
import { notify } from '@/lib/fav-store.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { saveMode } from '@/lib/mode.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { byDistance, formatDist, sideOf, snapNear } from '@/lib/geo.ts';
import { pollVisible } from '@/lib/poll.ts';

const REFRESH_MS = 30_000; // same as the station sheet; only the selected stop is polled (daily API quota)
import { pickMyBus, pickStartStop, splitNoInfo } from '@/lib/my-bus.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadAlerts, loadMe, statusOf, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import MyBusHero from './MyBusHero.tsx';
import WalkSheet from './WalkSheet.tsx';
import type { Station } from './StationSheet.tsx';
import AlertForm from './AlertForm.tsx';
import MyAlerts from './MyAlerts.tsx';
import OnceSheet from './OnceSheet.tsx';
import Sheet from './Sheet.tsx';
import BusView from './BusView.tsx';

const SOON_SEC = 180;
const NEAR_COUNT = 5;
const NEAR = 'near'; // selKey of the "가까운 정류장" chip: the closest stop

type NearStop = Station & { dist: number };

const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function MyBuses() {
  const favorites = useFavorites();
  const [selKey, setSelKey] = useState<string | null>(null);
  // /buses?stop=gg:200000078 (a home favorite card): open that stop.
  useEffect(() => { const s = new URLSearchParams(location.search).get('stop'); if (s) setSelKey(s); }, []);
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last' } | null>(null);
  const [once, setOnce] = useState(false);
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [flash, setFlash] = useState<string | null>(null);
  const [alias, setAlias] = useState<string | null>(null); // non-null = editing the selected stop's alias
  const [walk, setWalk] = useState(false);
  const [showNoInfo, setShowNoInfo] = useState(false);
  const [ready, setReady] = useState(false); // login and alerts known: the start stop won't jump after this
  const geo = useGeo();
  const [near, setNear] = useState<NearStop[] | null>(null);
  const localCount = useLocalFavoriteCount();

  useEffect(() => {
    const p = geo.pos;
    if (!p) return;
    const q = snapNear(p);
    fetch(`/api/stations?near=${q.lng},${q.lat}&r=1000`).then(r => r.json())
      .then(d => setNear(byDistance(p, (d.stations ?? []) as Station[]).slice(0, NEAR_COUNT)), () => setNear([]));
  }, [geo.pos]);

  // Alerts being watched right now: they decide which stop opens first (until the user picks one) and which bus is "내 버스".
  const watching = me ? alerts.filter(a => statusOf(a, me.pausedUntil) === 'watching') : [];
  const startKey = me && favorites?.length ? pickStartStop(favorites, watching) ?? `${favorites[0].region}:${favorites[0].id}` : NEAR;
  const key = selKey ?? startKey;
  const nearSel = key === NEAR ? near?.[0] : near?.find(s => `near:${s.region}:${s.id}` === key);
  // A nearby stop walks by distance; a favorite keeps its own walk time and ★.
  const sel: Favorite | null = (!ready || favorites === null) && !selKey ? null
    : nearSel ? { ...nearSel, walkMin: walkMinFromDist(nearSel.dist, false) }
    : favorites?.find(f => `${f.region}:${f.id}` === key) ?? null;
  const isFav = !!sel && !!favorites?.some(f => sameStop(f, sel));
  const nearMode = key === NEAR || key.startsWith('near:');
  const arrivals = useArrivals(sel);
  useEffect(() => { if (sel) recordOpen(`bus:${sel.region}:${sel.id}`, kstNow(new Date())); }, [sel?.region, sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
  const pick = sel && arrivals.list ? pickMyBus(arrivals.list, sel, watching) : null;
  // The hero's bus stays in the list too: its card keeps the alert status, ★ and 🌙 막차 the hero doesn't repeat.
  const { live, noInfo } = splitNoInfo(arrivals.list ?? []);

  const reloadAlerts = () => loadAlerts().then(setAlerts);
  useEffect(() => { saveMode('bus'); loadMe().then(async u => { setMe(u); if (u) await reloadAlerts(); setReady(true); }); }, []);

  const alertFor = (a: Arrival) => sel && alerts.find(x => sameStop({ region: x.region, id: x.station_id }, sel) && x.route_id === String(a.routeId) && x.kind !== 'last');
  const soon = arrivals.list?.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 < SOON_SEC);

  const card = (a: Arrival) => {
    const al = alertFor(a);
    const seats = a.remainSeatCnt1 !== null && a.remainSeatCnt1 >= 0 && a.predictTimeSec1 !== null ? a.remainSeatCnt1 : null;
    return (
      <div className="bus-card" key={`${a.routeId}-${a.staOrder}`} role="button" tabIndex={0} aria-label={`${a.routeName}번 버스 위치 보기`}
        onClick={e => { if (!(e.target as Element).closest('button, a')) setBus(a); }}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setBus(a); } }}>
        <div className="top">
          <div><span className="no">{a.routeName}</span><span className="dir">{a.routeDestName} 방면</span></div>
          {al ? <span className={`pill${al.active ? ' on' : ''}`}>{al.once_on ? '한 번 알림' : al.active ? '알림 켜짐' : '알림 꺼짐'}</span>
            : me ? <button className="pill tap-pill" onClick={() => setForm({ arrival: a, kind: 'arrival' })}>＋ 알림</button>
            : me === null ? <a className="pill tap-pill" href="/login?go=1">＋ 알림</a> : null}
        </div>
        <div className="bottom">
          <div>
            <div className={`big${a.predictTimeSec1 !== null && a.predictTimeSec1 < SOON_SEC ? '' : ' later'}`}>
              {a.predictTimeSec1 === null ? '정보 없음' : mins(a.predictTimeSec1)}
            </div>
            <div className="sub">
              {[a.locationNo1 !== null ? `${a.locationNo1}정거장 전` : null, a.predictTimeSec2 !== null ? `다음 ${mins(a.predictTimeSec2)}` : null].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="where">위치 ›</span>
            {seats !== null && <span className="pill">잔여 {seats}석</span>}
            {sel && isFav && <button className="pill tap-pill pin" aria-pressed={sel.pinned === a.routeId} onClick={() => togglePin(sel, a.routeId)}
              aria-label={`${a.routeName}번 내 버스로 고정`}>★</button>}
            {me && <button className="pill tap-pill" onClick={() => setForm({ arrival: a, kind: 'last' })} aria-label={`${a.routeName}번 막차 알림`}>🌙 막차</button>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="page">
      <div className="home-top">
        <Link href="/" className="link-btn" style={{ marginLeft: -10 }}>‹ 홈</Link>
        <Link href="/subway" className="title-btn">지하철로 전환</Link>
      </div>

      {me === null && localCount > 0 && (
        <div className="card nudge-band">
          <p>로그인하면 저장해 둔 정류장 {localCount}곳을 계속 쓸 수 있어요.</p>
          <a className="btn block google" href="/login?go=1&next=/buses">Google로 시작하기</a>
        </div>
      )}

      <div className="favs" role="group" aria-label="정류장 고르기">
        <button className="fav" aria-pressed={nearMode} onClick={() => { setSelKey(NEAR); setShowNoInfo(false); }}>
          <span className="av">📍{near?.[0] && <span className="badge">{formatDist(near[0].dist)}</span>}</span>
          <span className="name">가까운 정류장</span>
        </button>
        {favorites?.map(f => {
          const on = !nearMode && !!sel && sameStop(f, sel);
          return (
            <button key={`${f.region}:${f.id}`} className="fav" aria-pressed={on} onClick={() => { setSelKey(`${f.region}:${f.id}`); setShowNoInfo(false); }}>
              <span className="av">{favLabel(f).slice(0, 1)}{on && soon && <span className="badge">곧 도착</span>}</span>
              <span className="name">{favLabel(f)}</span>
              {!f.alias && favorites.some(o => o !== f && o.name === f.name) && <span className="name">{f.mobile_no?.trim()}</span>}
            </button>
          );
        })}
        <Link className="fav" href="/map"><span className="av">🔍</span><span className="name">정류장 찾기</span></Link>
      </div>

      {nearMode && !nearSel && (
        geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}>📍 위치 허용하고 가까운 정류장 보기</button>
        : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton card-skel" />
        : <div className="card empty"><p>위치를 쓸 수 없어서 가까운 정류장을 못 찾았어요.</p><Link className="btn" href="/map">지도에서 정류장 찾기</Link></div>
      )}

      {nearMode && near && near.length > 1 && (
        <div className="near-chips" role="group" aria-label="다른 가까운 정류장">
          {near.map(s => {
            const k = `near:${s.region}:${s.id}`;
            const same = near.filter(o => o.name === s.name);
            return (
              <button key={k} className="chip" aria-pressed={!!nearSel && sameStop(nearSel, s)} onClick={() => setSelKey(k)}>
                {s.name}<span className="muted"> {(same.length > 1 && s.toward ? `${s.toward} 방면` : sideOf(s, same)) ?? s.mobile_no?.trim() ?? ''} · {formatDist(s.dist)}</span>
              </button>
            );
          })}
        </div>
      )}

      {sel && (
        <>
          {alias !== null ? (
            <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameFavorite(sel, alias); setAlias(null); }}>
              <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder="예: 집 앞, 회사 앞"
                aria-label={`${sel.name} 별명`} enterKeyHint="done" />
              <button className="btn">저장</button>
              <button type="button" className="btn ghost" onClick={() => setAlias(null)}>취소</button>
            </form>
          ) : (
            <div className="section-title">
              <span className="ellipsis">{sel.alias ? `${sel.alias} · ` : ''}{sel.name}{sel.mobile_no?.trim() ? ` · ${sel.mobile_no.trim()}` : ''}</span>
              <span className="title-acts">
                {isFav && !nearMode && <button className="title-btn" onClick={() => setAlias(sel.alias ?? '')}>✎ 별명</button>}
                {/* tap again = unsave; a removed favorite falls back to the start stop */}
                <button className={`star-btn${isFav ? ' on' : ''}`} aria-pressed={isFav}
                  onClick={() => { if (isFav && !nearMode) setSelKey(null); toggleFavorite(sel); buzz(); }}>{isFav ? '★ 즐겨찾기됨' : '☆ 즐겨찾기'}</button>
              </span>
            </div>
          )}
          {flash && <div className="flash" role="status">✓ {flash}</div>}
          {pick && arrivals.at && (
            <MyBusHero paid={limitPlan(me?.plan ?? 'free', plansOn()) === 'paid'} stop={sel} pick={pick} fetchedAt={arrivals.at} onOpen={() => setBus(pick.arrival)} onWalk={() => (isFav && !nearMode ? setWalk(true) : notify('즐겨찾기한 정류장은 걸음 시간을 직접 정할 수 있어요.'))}
              onAlert={me ? () => setForm({ arrival: pick.arrival, kind: 'arrival' }) : undefined} />
          )}
          {me ? <button className="once-cta" onClick={() => setOnce(true)} disabled={!arrivals.list?.length}>🔔 다음 버스 한 번만 알려줘</button>
            : me === null ? <a className="once-cta" href="/login?go=1">🔔 다음 버스 한 번만 알려줘</a> : null}
          {arrivals.error && !arrivals.list && <p className="error">{arrivals.error}</p>}
          {arrivals.error && arrivals.at && staleLabel(arrivals.at.getTime(), Date.now()) && <p className="muted">{staleLabel(arrivals.at.getTime(), Date.now())}</p>}
          {!arrivals.list && !arrivals.error && [0, 1].map(i => <div key={i} className="skeleton card-skel" />)}
          {arrivals.at && (
            <button className="refresh" onClick={() => { arrivals.refresh(); buzz(); }}>
              {arrivals.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} 기준 · ↻ 새로고침
            </button>
          )}
          {arrivals.list?.length === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>지금 이 정류장에 오는 버스 정보가 없어요.</p></div>}
          {live.map(card)}
          {!!noInfo.length && (
            <button className="noinfo-toggle" aria-expanded={showNoInfo} onClick={() => setShowNoInfo(!showNoInfo)}>
              운행 정보 없는 버스 {noInfo.length}개 {showNoInfo ? '⌃' : '⌄'}
            </button>
          )}
          {showNoInfo && noInfo.map(card)}
        </>
      )}

      <MyAlerts me={me} alerts={alerts} />

      {once && sel && arrivals.list && (
        <OnceSheet station={sel} arrivals={arrivals.list} onClose={() => setOnce(false)}
          onSaved={m => { setOnce(false); setFlash(m); buzz(); reloadAlerts(); }} />
      )}
      {bus && sel && (
        <Sheet label={`${bus.routeName}번 버스 위치`} full onClose={() => setBus(null)}>
          <BusView target={{ routeId: String(bus.routeId), routeName: bus.routeName, dest: bus.routeDestName, stationId: sel.id, staOrder: bus.staOrder, plate: bus.plateNo1 }}
            onAlert={me ? () => { setBus(null); setForm({ arrival: bus, kind: 'arrival' }); } : undefined} />
        </Sheet>
      )}
      {walk && sel && <WalkSheet label={favLabel(sel)} initial={sel.walkMin ?? null} onSave={m => setWalkMin(sel, m)} onClose={() => setWalk(false)} />}
      {form && sel && (
        <Sheet label="알림 만들기" full onClose={() => setForm(null)}>
          <AlertForm station={sel} arrival={form.arrival} kind={form.kind} onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); setFlash(`${form.arrival.routeName}번 알림을 만들었어요`); buzz(); reloadAlerts(); }} />
        </Sheet>
      )}
    </div>
  );
}

/** Arrivals at one stop, refreshed while the page is visible. */
function useArrivals(stop: Station | null) {
  const [state, setState] = useState<{ list: Arrival[] | null; error: string | null; at: Date | null }>({ list: null, error: null, at: null });
  const [tick, setTick] = useState(0); // bump = refresh now
  const region = stop?.region, id = stop?.id;
  useEffect(() => setState({ list: null, error: null, at: null }), [region, id]); // a different stop starts from the skeleton
  useEffect(() => {
    if (!region || !id) return;
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/stations/${region}/${id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setState(s => ({ ...s, error: d?.message ?? '도착정보를 불러오지 못했어요.' })); return REFRESH_MS; }
      setState({ list: [...d.arrivals].sort((a: Arrival, b: Arrival) => order(a) - order(b)), error: null, at: new Date() });
      return REFRESH_MS;
    });
    return () => { alive = false; stop(); };
  }, [region, id, tick]);
  return { ...state, refresh: () => setTick(t => t + 1) };
}
