'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Arrival } from '@/lib/alert-logic.ts';
import { useFavorites, sameStop, renameFavorite, favLabel, togglePin, setWalkMin } from '@/lib/favorites.ts';
import { pickMyBus, pickStartStop, splitNoInfo } from '@/lib/my-bus.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadAlerts, loadMe, scheduleText, statusOf, whenText, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import MyBusHero from './MyBusHero.tsx';
import WalkSheet from './WalkSheet.tsx';
import type { Station } from './StationSheet.tsx';
import AlertForm from './AlertForm.tsx';
import StatusPill from './StatusPill.tsx';
import OnceSheet from './OnceSheet.tsx';
import Sheet from './Sheet.tsx';
import BusView from './BusView.tsx';

const REFRESH_MS = 30_000; // same as the station sheet; only the selected stop is polled (daily API quota)
const SOON_SEC = 180;

const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function MyBuses() {
  const favorites = useFavorites();
  const [selKey, setSelKey] = useState<string | null>(null);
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

  // Alerts being watched right now: they decide which stop opens first (until the user picks one) and which bus is "내 버스".
  const watching = me ? alerts.filter(a => statusOf(a, me.pausedUntil) === 'watching') : [];
  const startKey = favorites ? pickStartStop(favorites, watching) : null;
  const sel = !ready && !selKey ? null : favorites?.find(f => `${f.region}:${f.id}` === (selKey ?? startKey)) ?? favorites?.[0] ?? null;
  const arrivals = useArrivals(sel);
  const pick = sel && arrivals.list ? pickMyBus(arrivals.list, sel, watching) : null;
  // The hero's bus stays in the list too: its card keeps the alert status, ★ and 🌙 막차 the hero doesn't repeat.
  const { live, noInfo } = splitNoInfo(arrivals.list ?? []);

  const reloadAlerts = () => loadAlerts().then(setAlerts);
  useEffect(() => { loadMe().then(async u => { setMe(u); if (u) await reloadAlerts(); setReady(true); }); }, []);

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
            {sel && <button className="pill tap-pill pin" aria-pressed={sel.pinned === a.routeId} onClick={() => togglePin(sel, a.routeId)}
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
        <div className="wordmark">ta<em>you</em></div>
      </div>

      <div className="section-title"><span>즐겨찾는 정류장</span>{!!favorites?.length && <Link className="title-btn" href="/map">+ 추가</Link>}</div>
      {favorites === null ? null : favorites.length === 0 ? (
        <div className="card empty">
          <div className="ico">⭐</div>
          <p>자주 타는 정류장을 추가하면<br />여기서 버스가 실시간으로 보여요.</p>
          <Link className="btn" href="/map">지도에서 정류장 찾기</Link>
        </div>
      ) : (
        <div className="favs" role="group" aria-label="즐겨찾는 정류장">
          {favorites.map(f => {
            const on = !!sel && sameStop(f, sel);
            return (
              <button key={`${f.region}:${f.id}`} className="fav" aria-pressed={on} onClick={() => { setSelKey(`${f.region}:${f.id}`); setShowNoInfo(false); }}>
                <span className="av">{favLabel(f).slice(0, 1)}{on && soon && <span className="badge">곧 도착</span>}</span>
                <span className="name">{favLabel(f)}</span>
                {!f.alias && favorites.some(o => o !== f && o.name === f.name) && <span className="name">{f.mobile_no?.trim()}</span>}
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
              <button className="title-btn" onClick={() => setAlias(sel.alias ?? '')}>✎ 별명</button>
            </div>
          )}
          {flash && <div className="flash" role="status">✓ {flash}</div>}
          {pick && arrivals.at && (
            <MyBusHero stop={sel} pick={pick} fetchedAt={arrivals.at} onOpen={() => setBus(pick.arrival)} onWalk={() => setWalk(true)}
              onAlert={me ? () => setForm({ arrival: pick.arrival, kind: 'arrival' }) : undefined} />
          )}
          {me ? <button className="once-cta" onClick={() => setOnce(true)} disabled={!arrivals.list?.length}>🔔 다음 버스 한 번만 알려줘</button>
            : me === null ? <a className="once-cta" href="/login?go=1">🔔 다음 버스 한 번만 알려줘</a> : null}
          {arrivals.error && <p className="error">{arrivals.error}</p>}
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

      <div className="section-title"><span>내 알림</span>{me && alerts.length > 0 && <Link href="/alerts">전체 보기</Link>}</div>
      {me === null && (
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>로그인하면 버스가 가까워질 때 알림을 받을 수 있어요.</p>
          <a className="btn block google" href="/login?go=1">Google로 시작하기</a>
        </div>
      )}
      {me && alerts.length === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>아직 알림이 없어요. 버스 카드의 <b>＋ 알림</b>으로 만들어 보세요.</p></div>}
      {me && alerts.slice(0, 3).map(a => (
        <div className="card" key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="grow">
            <div style={{ fontWeight: 800 }}>{a.route_name} <span className="muted" style={{ fontWeight: 500 }}>· {whenText(a)}</span></div>
            <div className="muted">{a.station_name} · {scheduleText(a)}</div>
          </div>
          <StatusPill status={statusOf(a, me.pausedUntil)} />
        </div>
      ))}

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
    const load = async () => {
      if (document.hidden) return;
      const r = await fetch(`/api/stations/${region}/${id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return;
      if (r?.ok) setState({ list: [...d.arrivals].sort((a: Arrival, b: Arrival) => order(a) - order(b)), error: null, at: new Date() });
      else setState(s => ({ ...s, error: d?.message ?? '도착정보를 불러오지 못했어요.' }));
    };
    load();
    const t = setInterval(load, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [region, id, tick]);
  return { ...state, refresh: () => setTick(t => t + 1) };
}
