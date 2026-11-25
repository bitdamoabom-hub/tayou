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
import { markTownSeen, useCommunityMe, useMyPlaces } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { distM, formatDist, snapNear, type LatLng } from '@/lib/geo.ts';
import { accName, clearText, startText, type AccPin } from '@/lib/city.ts';
import { stationTitle } from '@/lib/subway.ts';
import PostList from '@/components/PostList.tsx';
import WriteSheet from '@/components/WriteSheet.tsx';
import TownMap from '@/components/TownMap.tsx';
import TownSheet, { PEEK } from '@/components/TownSheet.tsx';
import StationSheet, { type Station } from '@/components/StationSheet.tsx';
import { ReportList } from '@/components/ReportSheet.tsx';
import { Bus, ChevronRight, TriangleAlert, CircleHelp, Heart, House, Layers, LocateFixed, MapPin, Megaphone, PenLine, ShoppingBag, TrainFront,
  Utensils, X, type LucideIcon } from 'lucide-react';

type Feed = { groups: ReportGroup[]; posts: PostRow[]; more: boolean };
type Dong = { key: string; name: string; area: string };
const RADIUS_KEY = 'town-radius', LAYERS_KEY = 'town-layers';

const CHIPS: [string, string, LucideIcon][] = [['all', '전체', House], ['food', '맛집·카페', Utensils], ['news', '동네 소식', Megaphone],
  ['question', '질문·답변', CircleHelp], ['life', '생활정보', ShoppingBag], ['daily', '일상·취미', Heart], ['report', '교통 제보', TrainFront]];
const LAYER_ROWS: [keyof TownLayers, string][] = [['story', '이야기'], ['spot', '제보'], ['stop', '정류장·역'], ['acc', '사고·통제']];

const pinName = (p: TownPin) => (p.mode === 'subway' ? stationTitle(p.name) : p.name);
const walkMin = (m: number) => Math.max(1, Math.round(m / 70));
const chipIcon = (cat: string) => CHIPS.find(c => c[0] === cat)?.[2] ?? MapPin;

export default function TownPage() {
  const router = useRouter();
  const places = useMyPlaces();
  const { me } = useCommunityMe();
  const [pos, setPos] = useState<LatLng | null | false>(null); // null = asking, false = no location
  const [scope, setScope] = useState<'near' | 'mine'>('near');
  const [kakao, setKakao] = useState<any>(null); // null = loading, false = can't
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

  function locate(again = false) {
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
  }, []);
  useEffect(() => { if (pos === false) { setScope('mine'); setDong(null); } }, [pos]);
  useEffect(() => { // the map and my 동네's name (Kakao's address lookup; the location goes nowhere else)
    if (!pos) return;
    if (!KAKAO_KEY) { setKakao(false); setDong(null); return; }
    loadKakao(KAKAO_KEY).then(k => {
      setKakao(k);
      new k.maps.services.Geocoder().coord2RegionCode(pos.lng, pos.lat,
        (res: any, status: string) => setDong(status === k.maps.services.Status.OK ? dongPlace(res) : null));
    }, () => { setKakao(false); setDong(null); });
  }, [pos]);

  const near = scope === 'near' && !!pos;
  const posKey = pos ? `${pos.lng},${pos.lat}` : '';
  const mineKeys = (places ?? []).map(p => p.key).join(',');
  const ready = pick ? true : near ? dong !== undefined : scope === 'mine' && places !== undefined;
  const hasMap = near && !!kakao;
  const fixed = !hasMap && !(near ? kakao === null : pos === null); // no map coming: the sheet is the screen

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
  const pickName = pick && (pins.find(p => p.key === pick) ? pinName(pins.find(p => p.key === pick)!) : places?.find(p => p.key === pick)?.name ?? '이곳');
  const writePlaces = useMemo(() => {
    const out = new Map<string, MyPlace>();
    const add = (p: MyPlace) => { if (!out.has(p.key)) out.set(p.key, p); };
    if (pin) add({ key: pin.key, name: pinName(pin), mode: pin.mode });
    if (dong) add({ key: dong.key, name: dong.name, mode: 'dong' });
    pins.filter(p => p.mode === 'subway').slice(0, 2).forEach(p => add({ key: p.key, name: pinName(p), mode: p.mode }));
    (places ?? []).forEach(add);
    return [...out.values()];
  }, [pin, dong, pins, places]);
  const write = () => (me === null ? requestLogin('글은 로그인하고 쓸 수 있어요') : setWriting(true));
  const showReports = cat === 'all' || cat === 'report';
  const label = CATEGORIES[cat]?.label;
  const live = near && !pick ? liveCount(feed?.groups.length ?? 0, spots.length, accs.filter(a => a.kind === 'live').length) : 0;

  function arrivals(p: TownPin) {
    if (p.mode === 'subway') return router.push(`/subway?station=${encodeURIComponent(p.name)}`);
    if (p.region && p.id) setStop({ region: p.region, id: p.id, name: p.name, mobile_no: p.mobile_no, lng: p.lng, lat: p.lat });
  }
  const StoryIcon = story ? chipIcon(story.category) : null;

  return (
    <div className="page tw-page">
      <header className="tw-head">
        <span className="tw-head-ic"><MapPin size={20} aria-hidden /></span>
        <div className="grow">
          <select className="tw-scope" value={near ? 'near' : 'mine'} onChange={e => pickScope(e.target.value)} aria-label="어디 이야기를 볼까요">
            <option value="near" disabled={pos === false}>{pos === false ? '내 위치 주변 (위치 꺼짐)' : '내 위치 주변'}</option>
            <option value="mine">내 장소 (즐겨찾기·알림)</option>
          </select>
          <b className="tw-dong">{near ? dong?.area ?? '내 주변' : '내 장소'}</b>
        </div>
        {near && (
          <select className="tw-radius" value={radius} onChange={e => pickRadius(Number(e.target.value))} aria-label="반경">
            {TOWN_RADII.map(r => <option key={r} value={r}>{formatDist(r)}</option>)}
          </select>
        )}
      </header>
      <div className="cm-cats tw-chips" role="group" aria-label="이야기 종류">
        {CHIPS.map(([k, t, Icon]) => <button key={k} aria-pressed={cat === k} onClick={() => { setCat(k); setPicked(null); }}><Icon size={15} aria-hidden /> {t}</button>)}
      </div>

      <div className={`tw-stage${up || fixed ? ' up' : ''}${pin || spot || story || acc ? ' carded' : ''}`}>
        {hasMap ? (
          <div className="tw-map">
            {!writing && <TownMap kakao={kakao} at={pos as LatLng} radius={radius} pins={pins} spots={spots} stories={stories} accs={accs} layers={layers}
              picked={picked} onPick={pickMarker} lift={PEEK / 2} recenter={recenter} />}
          </div>
        ) : !fixed && <div className="tw-map skeleton" />}

        {hasMap && (
          <div className="tw-tools">
            <button className="tw-tool" onClick={() => setLayerMenu(o => !o)} aria-expanded={layerMenu} aria-label="지도에 보일 것"><Layers size={20} aria-hidden /></button>
            <button className="tw-tool" onClick={() => locate(true)} aria-label="내 위치로"><LocateFixed size={20} aria-hidden /></button>
          </div>
        )}
        {hasMap && layerMenu && (
          <div className="tw-layers" role="group" aria-label="지도에 보일 것">
            {LAYER_ROWS.map(([k, t]) => (
              <div key={k} className="tw-layer">
                <span className={`tw-key ${k}`} aria-hidden /> <span className="grow">{t}</span>
                <button className="switch" role="switch" aria-checked={layers[k]} aria-label={t} onClick={() => toggleLayer(k)} />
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
              <div className="muted">{kindLabel(story.category)} · {formatDist(story.dist)} · {agoText(Date.parse(story.createdAt), Date.now())}</div>
            </div>
            <span className="btn ghost">보기 <ChevronRight size={14} aria-hidden /></span>
          </Link>
        )}
        {spot && (
          <Link className="tw-peek" href={`/town/${spot.id}`}>
            {spot.photo ? <img className="tw-peek-ph" src={photoUrl(spot.photo)} alt="" /> : <span className="tw-emo">{kindEmoji(spot.category)}</span>}
            <div className="grow">
              <b>{spot.title}</b>
              <div className="muted">{kindLabel(spot.category)} · {formatDist(spot.dist)} · {agoText(Date.parse(spot.createdAt), Date.now())}</div>
            </div>
            <span className="btn ghost">보기 <ChevronRight size={14} aria-hidden /></span>
          </Link>
        )}
        {acc && (
          <div className="tw-peek tw-peek-acc">
            <span className={`tw-peek-ic acc${acc.kind === 'live' ? '' : ' dim'}`}><TriangleAlert size={20} aria-hidden /></span>
            <div className="grow">
              <div className="tw-acc-h"><b>{accName(acc.type)}</b><span>{acc.clearAt !== null && acc.clearAt > Date.now() && clearText(acc, Date.now())}</span></div>
              <p className="tw-acc-info">{acc.info}</p>
              <div className="muted">{[startText(acc.startedAt), '서울시', (n => n ? `근처 정류장 ${n}곳` : null)(pins.filter(p => distM(p, acc) <= 300).length)].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        )}
        {pin && (
          <div className="tw-peek">
            {pin.mode === 'subway' ? <TrainFront size={18} aria-hidden /> : <Bus size={18} aria-hidden />}
            <div className="grow">
              <b>{pinName(pin)}</b>
              <div className="muted">걸어서 {walkMin(pin.dist)}분 · 제보 {pin.reports} · 이야기 {pin.posts}</div>
            </div>
            <button className="btn ghost" onClick={() => { setPick(pin.key); setPicked(null); setUp(true); }}>이야기</button>
            <button className="btn ghost" onClick={() => arrivals(pin)}>도착 <ChevronRight size={14} aria-hidden /></button>
          </div>
        )}

        <TownSheet up={up} fixed={fixed} onUp={setUp} head={
          <div className="tw-sh-title">
            {pick ? (
              <>
                <b className="grow">{pickName} 이야기</b>
                <button className="link-btn" onClick={() => setPick(null)} aria-label="전체 보기"><X size={16} aria-hidden /> 전체</button>
              </>
            ) : <><b>동네 한 바퀴</b>{live > 0 && <span className="tw-live">LIVE {live}</span>}</>}
          </div>
        }>
          {pos === false && <p className="muted tw-off">위치를 켜면 내 주변 정류장·역과 동네 이야기를 지도로 볼 수 있어요.</p>}
          {scope === 'mine' && places !== undefined && !places.length && !pick && (
            <div className="card">
              <p style={{ marginTop: 0, lineHeight: 1.6 }}>정류장이나 역을 <b>즐겨찾기</b>하거나 <b>알림</b>을 만들면, 그곳의 제보와 이야기가 여기 모여요.</p>
              <Link className="btn block" href="/">홈에서 정류장 고르기</Link>
            </div>
          )}
          {error && <p className="error">불러오지 못했어요. 잠시 후 다시 열어 주세요.</p>}

          {ready && (feed === null ? <div className="skeleton card-skel" /> : (
            <>
              {showReports && (feed.groups.length > 0 || cat === 'report') && (
                <>
                  <div className="section-title"><span>{near && !pick ? '지금 내 주변 제보' : '지금 내 길 제보'} · 1시간</span></div>
                  <ReportList groups={feed.groups} onChange={() => load()} />
                </>
              )}
              {cat !== 'report' && (
                <>
                  <div className="section-title"><span><Megaphone size={16} aria-hidden /> {label ? `${label} 이야기` : '실시간 동네 소식'}</span><span className="muted" style={{ fontWeight: 500 }}>새것부터</span></div>
                  <PostList posts={feed.posts} empty={label ? `아직 ${label} 글이 없어요. 첫 글을 남겨 보세요.` : '아직 우리 동네 이야기가 없어요. 첫 글을 남겨 보세요.'}
                    more={feed.more && <button className="cm-more" onClick={() => load(feed.posts[feed.posts.length - 1]?.id)}>더 보기</button>} />
                </>
              )}
            </>
          ))}
        </TownSheet>

        <button className="tw-fab" onClick={write}><PenLine size={18} aria-hidden /> 글쓰기</button>
      </div>

      {writing && (
        <WriteSheet places={writePlaces} place={pick ?? pin?.key ?? null} category={CATEGORIES[cat] ? cat : undefined} kakao={kakao ?? false} me={pos || null}
          onClose={() => setWriting(false)} onSaved={id => { setWriting(false); router.push(`/town/${id}`); }} />
      )}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} />}
    </div>
  );
}
