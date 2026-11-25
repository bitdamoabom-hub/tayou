'use client';
// The bus screen: the home sky with the stop, a road of the buses coming, and the cards hanging off it. Design: docs/design/bus-mockups.html (A)
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Bus, Footprints, MapPin, Megaphone, Moon, PenLine, Pencil, Search, Star } from 'lucide-react';
import { staleLabel } from '@/lib/stale.ts';
import { dataTime, secLeft } from '@/lib/eta.ts';
import { useNow } from '@/lib/use-now.ts';
import Link from 'next/link';
import { kstNow, type Arrival } from '@/lib/alert-logic.ts';
import { recordOpen } from '@/lib/routine.ts';
import { useFavorites, useLocalFavoriteCount, sameStop, renameFavorite, favLabel, togglePin, setWalkMin, toggleFavorite, type Favorite } from '@/lib/favorites.ts';
import { notify } from '@/lib/fav-store.ts';
import { useGeo } from '@/lib/use-geo.ts';
import { saveMode } from '@/lib/mode.ts';
import { walkMinFromDist } from '@/lib/nearby.ts';
import { byDistance, formatDist, sideOf, snapNear } from '@/lib/geo.ts';
import { arrivalPollMs, pollVisible } from '@/lib/poll.ts';
import { useWeather } from '@/lib/use-weather.ts';
import { weatherText } from '@/lib/weather.ts';
import { sceneAt, skyWeather, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';

const REFRESH_MS = 30_000; // same as the station sheet; only the selected stop is polled (daily API quota)
import { busesJustLeft, type LeftBus } from '@/lib/just-left.ts';
import { pickMyBus, pickStartStop, roadBuses, watches, soonBuses, splitNoInfo, SOON_COUNT } from '@/lib/my-bus.ts';
import { chipsFor } from '@/lib/community.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import PlaceTicker, { usePlace } from './PlaceTicker.tsx';
import { CityChips, CitySheet, incidentTicks } from './CityInfo.tsx';
import { cityQuery, useCity } from '@/lib/use-city.ts';
import ReportSheet, { ReportList } from './ReportSheet.tsx';
import PostList from './PostList.tsx';
import WriteSheet from './WriteSheet.tsx';
import { AfterRideAsk, rememberRide } from './RideAsk.tsx';
import { useMyPlaces } from '@/lib/community-client.ts';
import { buzz } from '@/lib/haptics.ts';
import { loadAlerts, loadMe, statusOf, type AlertItem, type Me } from '@/lib/alerts-client.ts';
import { limitPlan, plansOn } from '@/lib/plan.ts';
import MyBusHero from './MyBusHero.tsx';
import WalkSheet from './WalkSheet.tsx';
import type { Station } from './StationSheet.tsx';
import AlertForm from './AlertForm.tsx';
import MyAlerts from './MyAlerts.tsx';
import LoadError from './LoadError.tsx';
import OnceSheet from './OnceSheet.tsx';
import Sheet from './Sheet.tsx';
import BusView from './BusView.tsx';
import BusRideSheet, { BusRideBanner, cancelBusRide, loadBusRide, type BusRide } from './BusRideSheet.tsx';
import LateRideButton from './LateRideButton.tsx';

const SOON_SEC = 180;
const NEAR_COUNT = 5;
const NEAR = 'near'; // selKey of the "가까운 정류장" chip: the closest stop
const IC = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const; // same line icons as the subway screen
const ROAD_MAX = 3; // stops drawn before mine on the road
const roadX = (n: number) => `${82 - (Math.min(n, ROAD_MAX + 0.4) / (ROAD_MAX + 0.4)) * 78}%`;

type NearStop = Station & { dist: number };

const mins = (sec: number) => (sec < 60 ? '곧 도착' : `${Math.round(sec / 60)}분`);
const order = (a: Arrival) => a.predictTimeSec1 ?? Infinity;

export default function MyBuses() {
  const favorites = useFavorites();
  const [selKey, setSelKey] = useState<string | null>(null);
  // /buses?stop=gg:200000078 (a home favorite card): open that stop.
  useEffect(() => { const q = new URLSearchParams(location.search), s = q.get('stop'); if (s) setSelKey(s); if (q.get('tab') === 'story') setTab('story'); }, []); // tab=story: home's 제보 line
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [form, setForm] = useState<{ arrival: Arrival; kind: 'arrival' | 'last' } | null>(null);
  const [once, setOnce] = useState(false);
  const [bus, setBus] = useState<Arrival | null>(null); // 버스 위치 보기
  const [ride, setRide] = useState<BusRide | null | undefined>(undefined); // 하차 알림 in progress (undefined = not known yet)
  const [riding, setRiding] = useState<Arrival | null>(null); // 탔어요 → BusRideSheet
  const [tab, setTab] = useState<'soon' | 'all' | 'story'>('soon'); // remembered only while on this stop
  const [report, setReport] = useState<{ target: string | null } | null>(null); // 📣 제보 sheet
  const tabsRef = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false); // ✏️ 글쓰기 sheet
  const my = useMyPlaces(writing); // only for the write sheet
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
  // A stop key from a link that's no longer a favorite (unsaved, or never was) opens the start stop instead of an empty screen.
  const stale = !!selKey && selKey !== NEAR && !selKey.startsWith('near:') && !!favorites && !favorites.some(f => `${f.region}:${f.id}` === selKey);
  const key = (!stale && selKey) || startKey;
  const nearSel = key === NEAR ? near?.[0] : near?.find(s => `near:${s.region}:${s.id}` === key);
  // A nearby stop walks by distance; a favorite keeps its own walk time and ★.
  const sel: Favorite | null = (!ready || favorites === null) && !selKey ? null
    : nearSel ? { ...nearSel, walkMin: walkMinFromDist(nearSel.dist, false) }
    : favorites?.find(f => `${f.region}:${f.id}` === key) ?? null;
  const isFav = !!sel && !!favorites?.some(f => sameStop(f, sel));
  const nearMode = key === NEAR || key.startsWith('near:');
  const arrivals = useArrivals(sel);
  const now = useNow(10_000), left = (sec: number) => (arrivals.at ? secLeft(sec, arrivals.at.getTime(), now) : sec);
  useEffect(() => { if (sel) recordOpen(`bus:${sel.region}:${sel.id}`, kstNow(new Date())); }, [sel?.region, sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per stop
  const pick = sel && arrivals.list ? pickMyBus(arrivals.list, sel, watching) : null;
  // The hero's bus stays in the list too: its card keeps the alert status, ★ and 🌙 막차 the hero doesn't repeat.
  const { live, noInfo } = splitNoInfo(arrivals.list ?? []);
  const placeKey = sel ? `bus_stop:${sel.region}:${sel.id}` : null;
  const place = usePlace(placeKey);
  const groups = place.groups ?? [];

  const reloadAlerts = () => loadAlerts().then(setAlerts, () => {}); // after a save: a failed reload keeps the list shown
  const [meErr, setMeErr] = useState(false); // login or my alerts failed: arrivals still show, the alert status can't
  const loadMine = () => {
    setMeErr(false);
    loadMe().then(async u => { setMe(u); if (u) { loadBusRide().then(r => setRide(r ?? null)); setAlerts(await loadAlerts()); } })
      .catch(() => setMeErr(true)).finally(() => setReady(true));
  };
  useEffect(() => { saveMode('bus'); loadMine(); }, []);

  const alertFor = (a: Arrival) => sel && alerts.find(x => sameStop({ region: x.region, id: x.station_id }, sel) && watches(x, a.routeId) && x.kind !== 'last');
  // 탔어요 once the bus is at my stop or one away (the server finds which bus by plate, ±1 stop). Cards only when it's about to
  // arrive: at a busy stop most routes are "1정거장 전", and the button would replace 🌙 막차 on every card.
  const canRide = (a: Arrival) => !!me && a.locationNo1 !== null && a.locationNo1 <= 1 && a.predictTimeSec1 !== null;
  const rideOnCard = (a: Arrival) => canRide(a) && a.predictTimeSec1! < 60; // "곧 도착"
  const soon = arrivals.list?.some(a => a.predictTimeSec1 !== null && a.predictTimeSec1 < SOON_SEC);
  const choose = (k: string) => { setSelKey(k); setShowNoInfo(false); setTab('soon'); };
  const openReport = (target: string | null) => (me === null ? requestLogin('제보는 로그인하고 남길 수 있어요') : setReport({ target }));
  const openStory = () => { setTab('story'); setTimeout(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0); };
  const soonList = soonBuses(live, isFav ? sel?.pinned : undefined, new Set(alerts.filter(x => sel && sameStop({ region: x.region, id: x.station_id }, sel)).flatMap(x => [Number(x.route_id), ...(x.also_routes ?? []).map(r => r.routeId)])));
  const targets = [...new Map(live.map(a => [String(a.routeId), { id: String(a.routeId), name: a.routeName }])).values()];

  const weather = useWeather(sel);
  const city = useCity(cityQuery(sel));
  const [cityOpen, setCityOpen] = useState(false);
  const [scene, setScene] = useState<Scene | null>(null); // after mount: server and phone clocks differ
  useEffect(() => { const f = () => setScene(sceneAt(new Date())); f(); const t = setInterval(f, 60_000); return () => clearInterval(t); }, []);
  const wx = skyWeather(weather);
  const svg = useMemo(() => (scene ? skySvg(scene, wx) : ''), [scene, wx]);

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
            <div className={`big${a.predictTimeSec1 !== null && left(a.predictTimeSec1) < SOON_SEC ? '' : ' later'}`}>
              {a.predictTimeSec1 === null ? '정보 없음' : mins(left(a.predictTimeSec1))}
            </div>
            <div className="sub">
              {[a.locationNo1 !== null ? `${a.locationNo1}정거장 전` : null, a.predictTimeSec2 !== null ? `다음 ${mins(left(a.predictTimeSec2))}` : null].filter(Boolean).join(' · ')}
              {chipsFor(groups, String(a.routeId)).map(c => <span key={c.text} className={`rp-chip ${c.tone}`}>{c.text}</span>)}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="where">위치 ›</span>
            {seats !== null && <span className="pill">잔여 {seats}석</span>}
            {sel && isFav && <button className="pill tap-pill pin" aria-pressed={sel.pinned === a.routeId} onClick={() => togglePin(sel, a.routeId)}
              aria-label={`${a.routeName}번 내 버스로 고정`}>★</button>}
            {rideOnCard(a) ? <button className="pill tap-pill on" onClick={() => setRiding(a)} aria-label={`${a.routeName}번 탔어요, 하차 알림`}><Bus size={14} aria-hidden /> 탔어요</button>
              : me && <button className="pill tap-pill" onClick={() => setForm({ arrival: a, kind: 'last' })} aria-label={`${a.routeName}번 막차 알림`}><Moon size={14} aria-hidden /> 막차</button>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="page">
      <header className={`hh sub-sky${scene ? ` sky-${scene}` : ''}${wx === 'clear' ? '' : ' wet'}`}>
        {/* our own drawing (lib/sky-svg.ts): numbers only, no outside text */}
        {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="sub-nav">
          <Link href="/">‹ 홈</Link>
          <Link href="/subway">지하철로 전환</Link>
        </div>
        {sel && alias !== null ? (
          <form className="alias-edit" onSubmit={e => { e.preventDefault(); renameFavorite(sel, alias); setAlias(null); }}>
            <input autoFocus value={alias} onChange={e => setAlias(e.target.value)} maxLength={12} placeholder="예: 집 앞, 회사 앞"
              aria-label={`${sel.name} 별명`} enterKeyHint="done" />
            <button className="btn">저장</button>
            <button type="button" className="btn ghost" onClick={() => setAlias(null)}>취소</button>
          </form>
        ) : (
          <div className="sub-stn">
            <h1 className="ellipsis">{sel ? `${sel.alias ? `${sel.alias} · ` : ''}${sel.name}` : '버스'}</h1>
            {sel && <small>{[sel.mobile_no?.trim(), sel.toward && `${sel.toward} 방면`].filter(Boolean).join(' · ')}</small>}
          </div>
        )}
        {sel && (
          <div className="sub-meta">
            <button onClick={() => (isFav && !nearMode ? setWalk(true) : notify('즐겨찾기한 정류장은 걸음 시간을 직접 정할 수 있어요.'))}>
              <Footprints {...IC} /> {sel.walkMin ? `걸어서 ${nearSel ? '약 ' : ''}${sel.walkMin}분` : '걸음 시간 정하기'}
            </button>
            {weather && <span>{weatherText(weather)}<small>기상청</small></span>}
            <CityChips city={city} bus onOpen={() => setCityOpen(true)} />
            {/* tap again = unsave; a removed favorite falls back to the start stop */}
            <button className={isFav ? 'on' : ''} aria-pressed={isFav}
              onClick={() => { if (isFav && !nearMode) setSelKey(null); toggleFavorite(sel); buzz(); }}><Star {...IC} />{isFav ? '즐겨찾기됨' : '즐겨찾기'}</button>
            {isFav && !nearMode && alias === null && <button onClick={() => setAlias(sel.alias ?? '')}><Pencil {...IC} /> 별명</button>}
          </div>
        )}
        {sel && <PlaceTicker groups={place.groups} posts={place.posts} acc={incidentTicks(city, Date.now())} onAcc={() => setCityOpen(true)} onOpen={openStory} onReport={() => openReport(null)} />}
        <div className="sub-pick" role="group" aria-label="정류장 고르기">
          <button aria-pressed={key === NEAR} onClick={() => choose(NEAR)}>
            <MapPin {...IC} />가까운 정류장{near?.[0] && <small>{formatDist(near[0].dist)}</small>}
          </button>
          {nearMode && near?.slice(1).map(s => {
            const k = `near:${s.region}:${s.id}`;
            const same = near.filter(o => o.name === s.name);
            const side = (same.length > 1 && s.toward ? `${s.toward} 방면` : sideOf(s, same)) ?? s.mobile_no?.trim();
            return (
              <button key={k} aria-pressed={key === k} onClick={() => choose(k)}>
                {s.name}<small>{side ? `${side} · ` : ''}{formatDist(s.dist)}</small>
              </button>
            );
          })}
          {favorites?.map(f => {
            const on = !nearMode && !!sel && sameStop(f, sel);
            return (
              <button key={`${f.region}:${f.id}`} aria-pressed={on} onClick={() => choose(`${f.region}:${f.id}`)}>
                <Star {...IC} />{favLabel(f)}
                {!f.alias && favorites.some(o => o !== f && o.name === f.name) && <small>{f.mobile_no?.trim()}</small>}
                {on && soon && <small>곧 도착</small>}
              </button>
            );
          })}
          <Link href="/map?find=1"><Search {...IC} />정류장 찾기</Link>
        </div>
        {sel && !!live.length && <BusRoad list={live} picked={pick?.arrival.routeId ?? null} name={favLabel(sel)} left={left} />}
      </header>

      <div className="sub-over">
        {meErr && <LoadError what="내 알림을" onRetry={loadMine} />}
        {me === null && localCount > 0 && (
          <div className="card nudge-band">
            <p>로그인하면 저장해 둔 정류장 {localCount}곳을 계속 쓸 수 있어요.</p>
            <a className="btn block google" href="/login?go=1&next=/buses">Google로 시작하기</a>
          </div>
        )}

        {nearMode && !nearSel && (
          geo.state === 'prompt' ? <button className="once-cta" onClick={geo.ask}><MapPin size={16} aria-hidden /> 위치 허용하고 가까운 정류장 보기</button>
          : geo.state === 'unknown' || (geo.state === 'granted' && near === null) ? <div className="skeleton card-skel" />
          : <div className="card empty"><p>위치를 쓸 수 없어서 가까운 정류장을 못 찾았어요.</p><Link className="btn" href="/map">지도에서 정류장 찾기</Link></div>
        )}

        {sel && (
          <>
            {flash && <div className="flash" role="status">✓ {flash}</div>}
            {ride === null && <AfterRideAsk mode="bus" riding={false} />}
            {ride && <BusRideBanner ride={ride} onCancel={() => { cancelBusRide(); setRide(null); buzz(); }} />}
            {/* 방금 떠난 버스: got on, then opened the app as it pulled out */}
            {me && arrivals.left.filter(l => l.a.plateNo1 !== ride?.plate).map(({ a }) => (
              <LateRideButton key={a.routeId} icon={Bus} title={`방금 떠난 ${a.routeName}번 탔어요`}
                sub={`차량 ${a.plateNo1!.slice(-4)} · 내릴 때 알려 줘`} onClick={() => setRiding(a)} />
            ))}
            {pick && arrivals.at && (
              <MyBusHero paid={limitPlan(me?.plan ?? 'free', plansOn()) === 'paid'} stop={sel} pick={pick} fetchedAt={arrivals.at} onOpen={() => setBus(pick.arrival)} onWalk={() => (isFav && !nearMode ? setWalk(true) : notify('즐겨찾기한 정류장은 걸음 시간을 직접 정할 수 있어요.'))}
                onAlert={me ? () => setForm({ arrival: pick.arrival, kind: 'arrival' }) : undefined}
                onRide={canRide(pick.arrival) ? () => setRiding(pick.arrival) : undefined}
                reports={chipsFor(groups, String(pick.arrival.routeId))} onReport={() => openReport(String(pick.arrival.routeId))} />
            )}
            {me ? <button className="once-cta" onClick={() => setOnce(true)} disabled={!arrivals.list?.length}><Bell size={16} aria-hidden /> 다음 버스 한 번만 알려줘</button>
              : me === null ? <a className="once-cta" href="/login?go=1"><Bell size={16} aria-hidden /> 다음 버스 한 번만 알려줘</a> : null}
            {arrivals.error && !arrivals.list && <p className="error">{arrivals.error}</p>}
            {arrivals.error && arrivals.at && staleLabel(arrivals.at.getTime(), Date.now()) && <p className="muted">{staleLabel(arrivals.at.getTime(), Date.now())}</p>}
            {!arrivals.list && !arrivals.error && [0, 1].map(i => <div key={i} className="skeleton card-skel" />)}
            {arrivals.at && (
              <button className="refresh" onClick={() => { arrivals.refresh(); buzz(); }}>
                {arrivals.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} 기준 · ↻ 새로고침
              </button>
            )}
            {arrivals.list?.length === 0 && <div className="card"><p className="muted" style={{ margin: 0 }}>지금 이 정류장에 오는 버스 정보가 없어요.</p></div>}
            {!!arrivals.list?.length && (
              <div className="card bus-tabs" ref={tabsRef}>
                <div className="sub-tabs" role="tablist" aria-label="버스 목록">
                  <button role="tab" aria-selected={tab === 'soon'} onClick={() => setTab('soon')}><b>곧 오는</b><span>{Math.min(SOON_COUNT, live.length)}대</span></button>
                  <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}><b>전체 버스</b><span>{live.length + noInfo.length}대</span></button>
                  <button role="tab" aria-selected={tab === 'story'} onClick={() => setTab('story')}><b>이야기</b><span>{groups.length + (place.posts?.length ?? 0) ? `소식 ${groups.length + (place.posts?.length ?? 0)}` : '제보 남기기'}</span></button>
                </div>
              </div>
            )}
            {tab === 'soon' && soonList.map(card)}
            {tab === 'soon' && live.length + noInfo.length > soonList.length && (
              <button className="bus-rest" onClick={() => setTab('all')}>나머지 {live.length + noInfo.length - soonList.length}대는 전체 버스에서 ›</button>
            )}
            {tab === 'all' && live.map(card)}
            {tab === 'all' && !!noInfo.length && (
              <button className="noinfo-toggle" aria-expanded={showNoInfo} onClick={() => setShowNoInfo(!showNoInfo)}>
                운행 정보 없는 버스 {noInfo.length}개 {showNoInfo ? '⌃' : '⌄'}
              </button>
            )}
            {tab === 'all' && showNoInfo && noInfo.map(card)}
            {tab === 'story' && (
              <>
                <div className="rp-acts">
                  <button className="btn" onClick={() => openReport(pick ? String(pick.arrival.routeId) : null)}><Megaphone size={16} aria-hidden /> 제보</button>
                  <button className="btn ghost" onClick={() => (me === null ? requestLogin('글은 로그인하고 쓸 수 있어요') : setWriting(true))}><PenLine size={16} aria-hidden /> 글쓰기</button>
                </div>
                <div className="section-title"><span>지금 이 정류장 · 1시간</span></div>
                {place.groups ? <ReportList groups={groups} onChange={() => place.reload(true)} /> : <div className="skeleton card-skel" />}
                <div className="section-title"><span>이야기{place.posts?.length ? ` · ${place.posts.length}` : ''}</span><a href="/town">동네 탭 ›</a></div>
                {place.posts ? <PostList posts={place.posts} showPlace={false} /> : <div className="skeleton card-skel" />}
              </>
            )}
          </>
        )}
      </div>

      <MyAlerts me={me} alerts={alerts} />

      {cityOpen && city && <CitySheet city={city} bus onClose={() => setCityOpen(false)} />}
      {once && sel && arrivals.list && (
        <OnceSheet station={sel} arrivals={arrivals.list} onClose={() => setOnce(false)}
          onSaved={m => { setOnce(false); setFlash(m); buzz(); reloadAlerts(); }} />
      )}
      {bus && sel && (
        <Sheet label={`${bus.routeName}번 버스 위치`} full onClose={() => setBus(null)}>
          <BusView target={{ routeId: String(bus.routeId), routeName: bus.routeName, dest: bus.routeDestName, stationId: sel.id, staOrder: bus.staOrder, plate: bus.plateNo1, region: sel.region, stopName: favLabel(sel) }}
            onAlert={me ? () => { setBus(null); setForm({ arrival: bus, kind: 'arrival' }); } : undefined} />
        </Sheet>
      )}
      {riding && sel && (
        <BusRideSheet bus={{ routeId: String(riding.routeId), routeName: riding.routeName, stationId: sel.id, staOrder: riding.staOrder, plate: riding.plateNo1 }}
          onClose={() => setRiding(null)}
          onSaved={r => { setRide(r); setRiding(null); if (placeKey) rememberRide('bus', { place: placeKey, placeName: favLabel(sel), targetId: r.routeId, targetName: r.routeName }); setFlash(`${r.destName}에 가까워지면 알려 드릴게요`); buzz(); }} />
      )}
      {report && sel && placeKey && (
        <ReportSheet place={placeKey} placeName={favLabel(sel)} mode="bus" targets={targets} target={report.target}
          onClose={() => setReport(null)} onSaved={() => { setReport(null); setFlash('제보를 보냈어요. 1시간쯤 보여요'); place.reload(true); }} />
      )}
      {writing && sel && placeKey && (
        <WriteSheet places={[{ key: placeKey, name: favLabel(sel), mode: 'bus' }, ...(my ?? []).filter(x => x.key !== placeKey)]} place={placeKey}
          onClose={() => setWriting(false)} onSaved={() => { setWriting(false); setFlash('글을 올렸어요'); place.reload(true); }} />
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

/** The road across the sky: my stop on the right, buses coming from the left by stops away; the hero's route lit. */
function BusRoad({ list, picked, name, left }: { list: Arrival[]; picked: number | null; name: string; left: (sec: number) => number }) {
  return (
    <div className="bus-road" aria-hidden="true">
      <i className="bar" />
      {Array.from({ length: ROAD_MAX }, (_, i) => <i key={i} className="st" style={{ left: roadX(i + 1) }} />)}
      <i className="st" style={{ left: '94%' }} />
      <i className="st me" style={{ left: roadX(0) }} />
      <span className="nm me" style={{ left: roadX(0) }}>{name}</span>
      {roadBuses(list, ROAD_MAX, picked).map(({ a, n, more }) => (
        <span key={`${a.routeId}-${a.staOrder}`} className={`bus${a.routeId === picked ? '' : ' off'}`} style={{ left: roadX(Math.max(0, n - 0.25)) }}>
          <b>{mins(left(a.predictTimeSec1!))}</b>
          <i>{a.routeName}{more ? ` +${more}` : ''}</i>
        </span>
      ))}
    </div>
  );
}

/** Arrivals at one stop, refreshed while the page is visible. */
function useArrivals(stop: Station | null) {
  const [state, setState] = useState<{ list: Arrival[] | null; error: string | null; at: Date | null; left: LeftBus[] }>({ list: null, error: null, at: null, left: [] });
  const [tick, setTick] = useState(0); // bump = refresh now
  const region = stop?.region, id = stop?.id;
  useEffect(() => setState({ list: null, error: null, at: null, left: [] }), [region, id]); // a different stop starts from the skeleton
  useEffect(() => {
    if (!region || !id) return;
    let alive = true;
    const stop = pollVisible(async () => {
      const r = await fetch(`/api/stations/${region}/${id}/arrivals`).catch(() => null);
      const d = await r?.json().catch(() => null);
      if (!alive) return null;
      if (!r?.ok) { setState(s => ({ ...s, error: d?.message ?? '도착정보를 불러오지 못했어요.' })); return REFRESH_MS; }
      const list = [...d.arrivals].sort((a: Arrival, b: Arrival) => order(a) - order(b)), now = dataTime(Date.now(), d.age); // when it was true
      setState(s => ({ list, error: null, at: new Date(now), left: s.list && s.at ? busesJustLeft(s.left, s.list, s.at.getTime(), list, now) : s.left }));
      return arrivalPollMs(list);
    });
    return () => { alive = false; stop(); };
  }, [region, id, tick]);
  return { ...state, refresh: () => setTick(t => t + 1) };
}
