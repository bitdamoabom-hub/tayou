'use client';
// 동네 탭: where I am (내 주변 or 내 장소, the radius), kind chips, a map filling the screen (이야기·제보·정류장 markers, layer and
// locate buttons), and the "동네 한 바퀴" sheet with live reports and posts pulled up over it. 내 장소 (favorites + alerts), location
// off or no Kakao: no map, the sheet stays up. Spec: docs/superpowers/specs/2026-11-25-town-map-sheet-design.md
// (on top of 2026-11-20-town-map-design.md and 2026-11-19-community-plan.md).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { agoText, CATEGORIES, dongPlace, groupByPlace, kindEmoji, kindLabel, liveCount, photoUrl, readLayers, TOWN_LAYERS, TOWN_RADII,
  TOWN_RADIUS, type MyPlace, type PostRow, type ReportGroup, type ReportRow, type SpotPin, type StoryPin, type TownLayers,
  type TownPin } from '@/lib/community.ts';
import { markTownSeen, takeTownNotice, useCommunityMe, useMyPlaces } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { loadNaver, NAVER_KEY } from '@/lib/naver.ts';
import { devPos, distM, formatDist, snapNear, type LatLng } from '@/lib/geo.ts';
import { accName, clearText, startText, type AccPin } from '@/lib/city.ts';
import { stationTitle } from '@/lib/subway.ts';
import { stationLabel } from '@/lib/station-names.ts';
import PostList from '@/components/PostList.tsx';
import WriteSheet from '@/components/WriteSheet.tsx';
import TownMap, { type FoodPin } from '@/components/TownMap.tsx';
import TownSheet, { PEEK } from '@/components/TownSheet.tsx';
import StationSheet, { type Station } from '@/components/StationSheet.tsx';
import { ReportList } from '@/components/ReportSheet.tsx';
import Sheet from '@/components/Sheet.tsx';
import PickInfo, { usePicks } from '@/components/PickInfo.tsx';
import ShowCard from '@/components/ShowCard.tsx';
import TipSheet from '@/components/TipSheet.tsx';
import { picksInArea, type FoodPick } from '@/lib/food-picks.ts';
import type { Key } from '@/lib/i18n/index.ts';
import { rich, useLang, useT } from '@/lib/i18n/client.tsx';
import { Bus, ChevronRight, List, Map as MapIcon, TriangleAlert, CircleHelp, Heart, House, Layers, LocateFixed, MapPin, Maximize2, Megaphone, Navigation, PenLine, ShoppingBag, Sparkles, Star,
  TrainFront, Utensils, X, type LucideIcon } from 'lucide-react';

type Feed = { groups: ReportGroup[]; posts: PostRow[]; more: boolean };
type Dong = { key: string; name: string; area: string };
const RADIUS_KEY = 'town-radius', LAYERS_KEY = 'town-layers';

const CHIPS: [string, Key, LucideIcon][] = [['all', 'town.chip.all', House], ['food', 'town.cat.food', Utensils], ['news', 'town.cat.news', Megaphone],
  ['question', 'town.cat.question', CircleHelp], ['life', 'town.cat.life', ShoppingBag], ['daily', 'town.cat.daily', Heart], ['report', 'town.chip.report', TrainFront]];
const LAYER_ROWS: [keyof TownLayers, Key][] = [['story', 'town.story'], ['spot', 'town.report'], ['stop', 'town.layer.stop'], ['acc', 'town.layer.acc']];

const pinName = (p: TownPin) => (p.mode === 'subway' ? stationTitle(p.name) : p.name);
const walkMin = (m: number) => Math.max(1, Math.round(m / 70));
const chipIcon = (cat: string) => CHIPS.find(c => c[0] === cat)?.[2] ?? MapPin;

export default function TownPage() {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const places = useMyPlaces();
  const { me } = useCommunityMe();
  const [pos, setPos] = useState<LatLng | null | false>(null); // null = asking, false = no location
  const [scope, setScope] = useState<'near' | 'mine'>('near');
  const [naver, setNaver] = useState<any>(null); // null = loading, false = can't
  const [kakao, setKakao] = useState<any>(null); // null = loading, false = can't (used for 동네 reverse geocode + fallback map)
  const [dong, setDong] = useState<Dong | null | undefined>(undefined); // undefined = looking it up
  const [radius, setRadius] = useState<number>(TOWN_RADIUS);
  const [pins, setPins] = useState<TownPin[]>([]);
  const [spots, setSpots] = useState<SpotPin[]>([]);
  const [stories, setStories] = useState<StoryPin[]>([]);
  const [incidents, setIncidents] = useState<AccPin[]>([]); // 서울시 돌발정보 in the radius
  const [layers, setLayers] = useState<TownLayers>(TOWN_LAYERS);
  const [layerMenu, setLayerMenu] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [up, setUp] = useState(false); // the sheet pulled up over the map
  const [picked, setPicked] = useState<string | null>(null); // marker with its card open
  const [pick, setPick] = useState<string | null>(null); // feed narrowed to one place
  const [cat, setCat] = useState('all');
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState(false);
  const [writing, setWriting] = useState(false);
  const [stop, setStop] = useState<Station | null>(null);
  const seq = useRef(0); // only the latest load lands (a slow 내 주변 answer can't overwrite one place's list)
  const fresh = useRef(0); // the post I just wrote: opened on the map when the reload brings it
  const [toast, setToast] = useState<Key | null>(null);
  const [food, setFood] = useState<(FoodPick & { dist: number }) | null>(null); // 주인장 픽 맛집 sheet
  const [showFoodCard, setShowFoodCard] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [view, setView] = useState<'feed' | 'map'>('feed'); // design 2026-12-01: the feed first, the map a tap away

  function locate(again = false) {
    const dev = devPos();
    if (dev) { setPos(snapNear(dev)); setRecenter(n => n + 1); return; }
    if (!navigator.geolocation) return setPos(false);
    navigator.geolocation.getCurrentPosition(p => { setPos(snapNear({ lat: p.coords.latitude, lng: p.coords.longitude })); setRecenter(n => n + 1); },
      () => { if (!again) setPos(false); }, { timeout: 8000, maximumAge: again ? 0 : 60_000 });
  }
  useEffect(() => {
    markTownSeen();
    try {
      const r = Number(localStorage.getItem(RADIUS_KEY)); if ((TOWN_RADII as readonly number[]).includes(r)) setRadius(r);
      setLayers(readLayers(localStorage.getItem(LAYERS_KEY)));
    } catch { /* private mode */ }
    locate();
    const n = takeTownNotice(); if (n) setToast(n);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => { if (pos === false) { setScope('mine'); setDong(null); } }, [pos]);
  useEffect(() => { // Naver map (in screen's lang) + Kakao reverse-geocode for my 동네 name
    if (!pos) return;
    if (NAVER_KEY) loadNaver(NAVER_KEY, lang).then(setNaver, () => setNaver(false));
    else setNaver(false);
    if (!KAKAO_KEY) { setKakao(false); setDong(null); return; }
    loadKakao(KAKAO_KEY).then(k => {
      setKakao(k);
      new k.maps.services.Geocoder().coord2RegionCode(pos.lng, pos.lat,
        (res: any, status: string) => setDong(status === k.maps.services.Status.OK ? dongPlace(res) : null));
    }, () => { setKakao(false); setDong(null); });
  }, [pos, lang]);

  const near = scope === 'near' && !!pos;
  const posKey = pos ? `${pos.lng},${pos.lat}` : '';
  const mineKeys = (places ?? []).map(p => p.key).join(',');
  const ready = pick ? true : near ? dong !== undefined : scope === 'mine' && places !== undefined;
  const hasMap = near && (!!naver || !!kakao);
  const mapLoading = naver === null || (!naver && kakao === null);
  const fixed = !hasMap && !(near ? mapLoading : pos === null); // no map coming: the sheet is the screen

  async function load(before?: number) {
    const q = new URLSearchParams({ cat });
    let path = '/api/community/feed';
    if (pick) q.set('keys', pick);
    else if (near && pos) {
      path = '/api/community/near';
      q.set('near', `${pos.lng},${pos.lat}`); q.set('r', String(radius));
      if (dong) q.set('dong', dong.key);
    } else if (mineKeys) q.set('keys', mineKeys);
    else return setFeed({ groups: [], posts: [], more: false });
    if (before) q.set('before', String(before));
    const my = ++seq.current;
    const d = await fetch(`${path}?${q}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (my !== seq.current) return;
    if (!d) return setError(true);
    setError(false);
    if (d.pins && !before) { setPins(d.pins); setSpots(d.spots ?? []); setStories(d.stories ?? []); setIncidents(d.incidents ?? []); } // one place's list keeps the markers
    if (fresh.current && !before) { // just wrote: its marker's card if it has one, else the list (newest first) pulled up
      const id = fresh.current, k = d.stories?.some((s: StoryPin) => s.id === id) ? `story:${id}` : d.spots?.some((s: SpotPin) => s.id === id) ? `spot:${id}` : null;
      fresh.current = 0;
      if (k) pickMarker(k); else setUp(true);
    }
    const groups = groupByPlace(d.reports as (ReportRow & { place: string; placeName: string })[]);
    setFeed(f => (before && f ? { groups: f.groups, posts: [...f.posts, ...d.posts], more: d.more } : { groups, posts: d.posts, more: d.more }));
  }
  useEffect(() => {
    if (!ready) return;
    setFeed(null);
    load();
    // load reads these
  }, [ready, near, pick, cat, radius, dong?.key, mineKeys, posKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickRadius(r: number) {
    setRadius(r); setPicked(null);
    try { localStorage.setItem(RADIUS_KEY, String(r)); } catch { /* private mode */ }
  }
  function pickScope(s: string) { setScope(s === 'near' ? 'near' : 'mine'); setPick(null); setPicked(null); }
  function toggleLayer(k: keyof TownLayers) {
    const next = { ...layers, [k]: !layers[k] };
    setLayers(next); setPicked(null);
    try { localStorage.setItem(LAYERS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }
  function pickMarker(k: string | null) { setPicked(k); setLayerMenu(false); if (k) setUp(false); }

  const pin = pins.find(p => p.key === picked) ?? null;
  const spot = spots.find(s => `spot:${s.id}` === picked) ?? null;
  const story = stories.find(s => `story:${s.id}` === picked) ?? null;
  const accs = cat === 'all' || cat === 'report' ? incidents : []; // road news: hidden under the other kinds' chips
  const acc = accs.find(a => `acc:${a.id}` === picked) ?? null;
  const pickPin = pick ? pins.find(p => p.key === pick) : undefined; // shown only: pinName stays Korean where it is stored (placeName)
  const pickName = pick && (pickPin ? (pickPin.mode === 'subway' ? stationLabel(pickPin.name, lang) : pickPin.name) : places?.find(p => p.key === pick)?.name ?? t('town.here'));
  const writePlaces = useMemo(() => {
    const out = new Map<string, MyPlace>();
    const add = (p: MyPlace) => { if (!out.has(p.key)) out.set(p.key, p); };
    if (pin) add({ key: pin.key, name: pinName(pin), mode: pin.mode });
    if (dong) add({ key: dong.key, name: dong.name, mode: 'dong' });
    pins.filter(p => p.mode === 'subway').slice(0, 2).forEach(p => add({ key: p.key, name: pinName(p), mode: p.mode }));
    (places ?? []).forEach(add);
    return [...out.values()];
  }, [pin, dong, pins, places]);
  const write = () => (me === null ? requestLogin('login.why.post') : setWriting(true));
  const showReports = cat === 'all' || cat === 'report';
  const label = CATEGORIES[cat] ? kindLabel(cat, t) : undefined;
  const live = near && !pick ? liveCount(feed?.groups.length ?? 0, spots.length, accs.filter(a => a.kind === 'live').length) : 0;

  function arrivals(p: TownPin) {
    if (p.mode === 'subway') return router.push(`/subway?station=${encodeURIComponent(p.name)}`);
    if (p.region && p.id) setStop({ region: p.region, id: p.id, name: p.name, mobile_no: p.mobile_no, lng: p.lng, lat: p.lat });
  }
  const StoryIcon = story ? chipIcon(story.category) : null;
  // 주인장 픽 맛집 (2026-11-29, user): under the 맛집 chip near 서울역·회현·명동 or 경동시장 (lib/food-picks.ts picksInArea)
  const foodOn = cat === 'food' && near && !pick, allPicks = usePicks(foodOn);
  const picks = useMemo(() => (foodOn && pos && allPicks ? picksInArea(allPicks, pos) : []), [foodOn, pos, allPicks]);
  const foods = useMemo<FoodPin[]>(() => picks.map(p => ({ id: p.id, lat: p.lat, lng: p.lng, name: p.t[lang].name, rating: p.rating })), [picks, lang]);
  const foodPin = picks.find(p => `food:${p.id}` === picked) ?? null;

  const list = (
    <>
    {pos === false && <p className="muted tw-off">{t('town.off')}</p>}
    {scope === 'mine' && places !== undefined && !places.length && !pick && (
      <div className="card">
        <p style={{ marginTop: 0, lineHeight: 1.6 }}>{rich(t('town.mineEmpty'))}</p>
        <Link className="btn block" href="/">{t('town.mineEmptyGo')}</Link>
      </div>
    )}
    {error && <p className="error">{t('town.loadFail')}</p>}

    {ready && (feed === null ? <div className="skeleton card-skel" /> : (
      <>
        {showReports && accs.length > 0 && near && !pick && (
          <>
            <div className="section-title"><span><TriangleAlert size={15} aria-hidden /> {t('town.accNear')}</span><span className="muted" style={{ fontWeight: 500 }}>{t('town.seoul')}</span></div>
            <div className="tw-acc-list">
              {accs.slice(0, 3).map(a => (
                <button key={a.id} type="button" className="card tw-acc-item" onClick={() => { setView('map'); pickMarker(`acc:${a.id}`); }}>
                  <span className={`tw-peek-ic acc${a.kind === 'live' ? '' : ' dim'}`}><TriangleAlert size={17} aria-hidden /></span>
                  <span className="grow">
                    <b>{accName(a.type, t)}{a.clearAt !== null && a.clearAt > Date.now() && <small> · {clearText(a, Date.now(), t)}</small>}</b>
                    <span className="muted ellipsis">{a.info}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              ))}
            </div>
          </>
        )}
        {showReports && (feed.groups.length > 0 || cat === 'report') && (
          <>
            <div className="section-title"><span>{t(near && !pick ? 'town.reportsNear' : 'town.reportsMine')}</span></div>
            <ReportList groups={feed.groups} onChange={() => load()} />
          </>
        )}
        {picks.length > 0 && (
          <>
            <div className="section-title"><span><Utensils size={16} aria-hidden /> {t('town.picks')}</span><span className="muted" style={{ fontWeight: 500 }}>{t('town.picksNote')}</span></div>
            <div className="pk-list">{picks.map(p => (
              <button key={p.id} className="card pk-row" onClick={() => setFood(p)}>
                <div className="grow"><b>{p.t[lang].name}</b><div className="muted">{p.t[lang].cat}</div></div>
                {p.rating > 0 && <span className="pk-star"><Star size={13} aria-hidden fill="currentColor" /> {p.rating}</span>}
                <span className="muted">{formatDist(p.dist)}</span>
              </button>
            ))}</div>
          </>
        )}
        {cat !== 'report' && (
          <>
            <div className="section-title"><span><Megaphone size={16} aria-hidden /> {label ? t('town.postsCat', { label }) : t('town.postsLive')}</span><span className="muted" style={{ fontWeight: 500 }}>{t('town.newest')}</span></div>
            <PostList feed={view === 'feed'} posts={feed.posts} empty={label ? t('town.emptyCat', { label }) : t('town.emptyTown')}
              more={feed.more && <button className="cm-more" onClick={() => load(feed.posts[feed.posts.length - 1]?.id)}>{t('town.more')}</button>} />
          </>
        )}
      </>
    ))}
    </>
  );

  return (
    <div className="page tw-page">
      {view === 'feed' ? (
        <header className="tw-head tw-head-feed">
          <h1 className="grow">{t('tab.town')}</h1>
          <select className="tw-scope" value={near ? 'near' : 'mine'} onChange={e => pickScope(e.target.value)} aria-label={t('town.scope.label')}>
            <option value="near" disabled={pos === false}>{t(pos === false ? 'town.scope.nearOff' : 'town.scope.near')}</option>
            <option value="mine">{t('town.scope.mine')}</option>
          </select>
          <button className="tw-tool" onClick={() => setView('map')} aria-label={t('town.v2.map')} title={t('town.v2.map')}><MapIcon size={19} aria-hidden /></button>
        </header>
      ) : (
        <header className="tw-head">
          <span className="tw-head-ic"><MapPin size={20} aria-hidden /></span>
          <div className="grow">
            <select className="tw-scope" value={near ? 'near' : 'mine'} onChange={e => pickScope(e.target.value)} aria-label={t('town.scope.label')}>
              <option value="near" disabled={pos === false}>{t(pos === false ? 'town.scope.nearOff' : 'town.scope.near')}</option>
              <option value="mine">{t('town.scope.mine')}</option>
            </select>
            <b className="tw-dong">{near ? dong?.area ?? t('town.head.near') : t('town.head.mine')}</b>
          </div>
          {near && (
            <select className="tw-radius" value={radius} onChange={e => pickRadius(Number(e.target.value))} aria-label={t('town.radius')}>
              {TOWN_RADII.map(r => <option key={r} value={r}>{formatDist(r)}</option>)}
            </select>
          )}
          <button className="tw-tool" onClick={() => setView('feed')} aria-label={t('town.v2.list')} title={t('town.v2.list')}><List size={19} aria-hidden /></button>
        </header>
      )}
      <div className="cm-cats tw-chips" role="group" aria-label={t('town.chipsLabel')}>
        {CHIPS.map(([k, label, Icon]) => <button key={k} aria-pressed={cat === k} onClick={() => { setCat(k); setPicked(null); }}><Icon size={15} aria-hidden /> {t(label)}</button>)}
      </div>

      {view === 'feed' ? (
        <div className="tw-feed">
          <button type="button" className="card tw-tip-cta" onClick={() => setTipOpen(true)}>
            <span className="tw-tip-ic"><Sparkles size={19} aria-hidden /></span>
            <span className="grow">
              <b>나만 아는 숨은 맛집 제보하기</b>
              <small>채택되면 내 닉네임 크레딧 + 추천(+1) 티어가 쌓여요</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </button>
          {list}
        </div>
      ) : (
      <div className={`tw-stage${up || fixed ? ' up' : ''}${pin || spot || story || acc || foodPin ? ' carded' : ''}`}>
        {hasMap ? (
          <div className="tw-map">
            {!writing && <TownMap naver={naver ?? false} kakao={kakao ?? false} at={pos as LatLng} radius={radius} pins={pins} spots={spots} stories={stories} accs={accs} foods={foods} layers={layers}
              picked={picked} onPick={pickMarker} lift={PEEK / 2} recenter={recenter} />}
          </div>
        ) : !fixed && <div className="tw-map skeleton" />}

        {hasMap && (
          <div className="tw-tools">
            <button className="tw-tool" onClick={() => setLayerMenu(o => !o)} aria-expanded={layerMenu} aria-label={t('town.layers')}><Layers size={20} aria-hidden /></button>
            <button className="tw-tool" onClick={() => locate(true)} aria-label={t('town.locate')}><LocateFixed size={20} aria-hidden /></button>
          </div>
        )}
        {hasMap && layerMenu && (
          <div className="tw-layers" role="group" aria-label={t('town.layers')}>
            {LAYER_ROWS.map(([k, label]) => (
              <div key={k} className="tw-layer">
                <span className={`tw-key ${k}`} aria-hidden /> <span className="grow">{t(label)}</span>
                <button className="switch" role="switch" aria-checked={layers[k]} aria-label={t(label)} onClick={() => toggleLayer(k)} />
              </div>
            ))}
          </div>
        )}

        {story && StoryIcon && (
          <Link className="tw-peek" href={`/town/${story.id}`}>
            {story.photo ? <img className="tw-peek-ph" src={photoUrl(story.photo)} alt="" />
              : <span className={`tw-peek-ic ${story.category}`}><StoryIcon size={20} aria-hidden /></span>}
            <div className="grow">
              <b>{story.title}</b>
              <div className="muted">{kindLabel(story.category, t)} · {formatDist(story.dist)} · {agoText(Date.parse(story.createdAt), Date.now(), t)}</div>
            </div>
            <span className="btn ghost">{t('town.view')} <ChevronRight size={14} aria-hidden /></span>
          </Link>
        )}
        {spot && (
          <Link className="tw-peek" href={`/town/${spot.id}`}>
            {spot.photo ? <img className="tw-peek-ph" src={photoUrl(spot.photo)} alt="" /> : <span className="tw-emo">{kindEmoji(spot.category)}</span>}
            <div className="grow">
              <b>{spot.title}</b>
              <div className="muted">{kindLabel(spot.category, t)} · {formatDist(spot.dist)} · {agoText(Date.parse(spot.createdAt), Date.now(), t)}</div>
            </div>
            <span className="btn ghost">{t('town.view')} <ChevronRight size={14} aria-hidden /></span>
          </Link>
        )}
        {foodPin && (
          <button className="tw-peek" onClick={() => setFood(foodPin)}>
            <span className="tw-peek-ic food"><Utensils size={20} aria-hidden /></span>
            <div className="grow">
              <b>{foodPin.t[lang].name}</b>
              <div className="muted">{[foodPin.t[lang].cat, foodPin.rating ? `★${foodPin.rating}` : '', formatDist(foodPin.dist)].filter(Boolean).join(' · ')}</div>
            </div>
            <span className="btn ghost">{t('town.view')} <ChevronRight size={14} aria-hidden /></span>
          </button>
        )}
        {acc && (
          <div className="tw-peek tw-peek-acc">
            <span className={`tw-peek-ic acc${acc.kind === 'live' ? '' : ' dim'}`}><TriangleAlert size={20} aria-hidden /></span>
            <div className="grow">
              <div className="tw-acc-h"><b>{accName(acc.type, t)}</b><span>{acc.clearAt !== null && acc.clearAt > Date.now() && clearText(acc, Date.now(), t)}</span></div>
              <p className="tw-acc-info">{acc.info}</p>
              <div className="muted">{[startText(acc.startedAt, t), t('town.seoul'), (n => n ? t('town.nearStops', { n }) : null)(pins.filter(p => distM(p, acc) <= 300).length)].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        )}
        {pin && (
          <div className="tw-peek">
            {pin.mode === 'subway' ? <TrainFront size={18} aria-hidden /> : <Bus size={18} aria-hidden />}
            <div className="grow">
              <b>{pin.mode === 'subway' ? stationLabel(pin.name, lang) : pin.name}</b>
              <div className="muted">{t('town.pinMeta', { min: walkMin(pin.dist), reports: pin.reports, posts: pin.posts })}</div>
            </div>
            <button className="btn ghost" onClick={() => { setPick(pin.key); setPicked(null); setUp(true); }}>{t('town.story')}</button>
            <button className="btn ghost" onClick={() => arrivals(pin)}>{t('town.arrivals')} <ChevronRight size={14} aria-hidden /></button>
          </div>
        )}

        <TownSheet up={up} fixed={fixed} onUp={setUp} head={
          <div className="tw-sh-title">
            {pick ? (
              <>
                <b className="grow">{t('town.pickTitle', { name: pickName || '' })}</b>
                <button className="link-btn" onClick={() => setPick(null)} aria-label={t('town.showAll')}><X size={16} aria-hidden /> {t('town.chip.all')}</button>
              </>
            ) : <><b>{t('town.sheetTitle')}</b>{live > 0 && <span className="tw-live">LIVE {live}</span>}</>}
          </div>
        }>
          {list}
        </TownSheet>

        {toast && <div className="toast" role="status">{t(toast)}</div>}
        <button className="tw-fab" onClick={write}><PenLine size={18} aria-hidden /> {t('town.write')}</button>
      </div>
      )}
      {view === 'feed' && <>
        {toast && <div className="toast" role="status">{t(toast)}</div>}
        <button className="tw-fab tw-fab-round" onClick={write} aria-label={t('town.write')}><PenLine size={22} aria-hidden /></button>
      </>}

      {writing && (
        <WriteSheet places={writePlaces} place={pick ?? pin?.key ?? null} category={CATEGORIES[cat] ? cat : undefined} naver={naver ?? false} kakao={kakao ?? false} me={pos || null}
          onClose={() => setWriting(false)} onSaved={id => { setWriting(false); setToast('town.posted'); fresh.current = id; load(); }} />
      )}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} />}
      {food && (
        <Sheet label={food.t[lang].name} onClose={() => { setFood(null); setShowFoodCard(false); }}>
          <h2>{food.t[lang].name}</h2>
          <div className="muted">{[lang === 'ko' ? null : food.t.ko.name, food.t[lang].cat, formatDist(food.dist)].filter(Boolean).join(' · ')}</div>
          <div className="ps-acts">
            <button className="btn" onClick={() => router.push(`/map?pick=${food.id}`)}><Navigation size={18} aria-hidden /> {t('route.directions')}</button>
            <button className="btn ghost ps-show" onClick={() => setShowFoodCard(true)} aria-label={t('route.showCard')} title={t('route.showCard')}><Maximize2 size={18} aria-hidden /></button>
          </div>
          <PickInfo pick={food} />
        </Sheet>
      )}
      {food && showFoodCard && (
        <ShowCard ko={food.t.ko.name} sub={[food.t[lang].name !== food.t.ko.name ? food.t[lang].name : null, food.t.ko.addr].filter(Boolean).join(' · ')}
          prompt={t('route.showGo')} onClose={() => setShowFoodCard(false)} />
      )}
      {tipOpen && <TipSheet onClose={() => setTipOpen(false)} />}
    </div>
  );
}
