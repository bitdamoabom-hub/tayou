'use client';
// 동네 탭: my 동네 header, category chips, the map card around me (pins on stations and stops), shortcut tiles, live reports, then
// posts. 내 장소 (favorites + alerts) is the other view, and the fallback when location is off.
// Spec: docs/superpowers/specs/2026-11-20-town-map-design.md (on top of 2026-11-19-community-plan.md).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { agoText, CATEGORIES, dongPlace, groupByPlace, kindEmoji, kindLabel, photoUrl, TOWN_RADII, TOWN_RADIUS, type MyPlace, type PostRow,
  type ReportGroup, type ReportRow, type SpotPin, type TownPin } from '@/lib/community.ts';
import { markTownSeen, useCommunityMe, useMyPlaces } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { KAKAO_KEY, loadKakao } from '@/lib/kakao.ts';
import { formatDist, snapNear, type LatLng } from '@/lib/geo.ts';
import { stationTitle } from '@/lib/subway.ts';
import { sceneAt, type Scene } from '@/lib/sky-scene.ts';
import { skySvg } from '@/lib/sky-svg.ts';
import PostList from '@/components/PostList.tsx';
import WriteSheet from '@/components/WriteSheet.tsx';
import TownMap from '@/components/TownMap.tsx';
import StationSheet, { type Station } from '@/components/StationSheet.tsx';
import { ReportList } from '@/components/ReportSheet.tsx';
import { Bus, ChevronRight, CircleHelp, House, MapPin, Megaphone, MessageCircle, PenLine, Search, ShieldAlert, TrainFront, Utensils,
  X, type LucideIcon } from 'lucide-react';

type Feed = { groups: ReportGroup[]; posts: PostRow[]; more: boolean };
type Dong = { key: string; name: string; area: string };
const RADIUS_KEY = 'town-radius';

const CHIPS: [string, string, LucideIcon][] = [['all', '전체', House], ['food', '맛집·카페', Utensils], ['news', '동네 소식', Megaphone],
  ['question', '질문', CircleHelp], ['lost', '분실물', Search], ['safety', '안전', ShieldAlert], ['report', '교통 제보', TrainFront]];
const TILES: [string, string, string, LucideIcon][] = [['food', '맛집·카페', '근처 맛집 추천', Utensils], ['news', '동네 소식', '우리 동네 이야기', MessageCircle],
  ['question', '질문', '궁금한 것 묻기', CircleHelp], ['lost', '분실물', '잃어버린 물건', Search]];

const pinName = (p: TownPin) => (p.mode === 'subway' ? stationTitle(p.name) : p.name);
const walkMin = (m: number) => Math.max(1, Math.round(m / 70));

function TownHero({ area }: { area: string | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const scene: Scene | null = now === null ? null : sceneAt(new Date(now));
  const svg = useMemo(() => (scene ? skySvg(scene, 'clear') : ''), [scene]);
  return (
    <header className={`hh sub-sky rh tw-hero${scene ? ` sky-${scene}` : ''}`}>
      {scene && <div className="hh-sky" dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="rh-body">
        <div className="tw-loc"><MapPin size={14} aria-hidden /> {area ?? '내 주변'}</div>
        <div className="rh-big">우리 동네의<br /><em>모든 이야기</em>가 여기 있어요</div>
        <div className="rh-sub">맛집부터 생활 정보까지, 지금 바로 동네 이야기를 만나 보세요</div>
      </div>
    </header>
  );
}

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
  const [picked, setPicked] = useState<string | null>(null); // pin with its card open
  const [pick, setPick] = useState<string | null>(null); // feed narrowed to one place
  const [cat, setCat] = useState('all');
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState(false);
  const [writing, setWriting] = useState(false);
  const [stop, setStop] = useState<Station | null>(null);
  const seq = useRef(0); // only the latest load lands (a slow 내 주변 answer can't overwrite one place's list)

  useEffect(() => {
    markTownSeen();
    try { const r = Number(localStorage.getItem(RADIUS_KEY)); if ((TOWN_RADII as readonly number[]).includes(r)) setRadius(r); } catch { /* private mode */ }
    if (!navigator.geolocation) return setPos(false);
    navigator.geolocation.getCurrentPosition(p => setPos(snapNear({ lat: p.coords.latitude, lng: p.coords.longitude })),
      () => setPos(false), { timeout: 8000, maximumAge: 60_000 });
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
  const mineKeys = (places ?? []).map(p => p.key).join(',');
  const ready = pick ? true : near ? dong !== undefined : scope === 'mine' && places !== undefined;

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
    if (d.pins && !before) { setPins(d.pins); setSpots(d.spots ?? []); }
    const groups = groupByPlace(d.reports as (ReportRow & { place: string; placeName: string })[]);
    setFeed(f => (before && f ? { groups: f.groups, posts: [...f.posts, ...d.posts], more: d.more } : { groups, posts: d.posts, more: d.more }));
  }
  useEffect(() => {
    if (!ready) return;
    setFeed(null);
    load();
    // load reads these
  }, [ready, near, pick, cat, radius, dong?.key, mineKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickRadius(r: number) {
    setRadius(r); setPicked(null);
    try { localStorage.setItem(RADIUS_KEY, String(r)); } catch { /* private mode */ }
  }
  function pickScope(s: string) { setScope(s === 'near' ? 'near' : 'mine'); setPick(null); setPicked(null); }

  const pin = pins.find(p => p.key === picked) ?? null;
  const spot = spots.find(s => `spot:${s.id}` === picked) ?? null;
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

  function arrivals(p: TownPin) {
    if (p.mode === 'subway') return router.push(`/subway?station=${encodeURIComponent(p.name)}`);
    if (p.region && p.id) setStop({ region: p.region, id: p.id, name: p.name, mobile_no: p.mobile_no, lng: p.lng, lat: p.lat });
  }

  return (
    <div className="page">
      <TownHero area={near ? dong?.area ?? null : '내 장소'} />
      <div className="sub-over">
        <div className="cm-cats tw-chips" role="group" aria-label="이야기 종류">
          {CHIPS.map(([k, t, Icon]) => <button key={k} aria-pressed={cat === k} onClick={() => setCat(k)}><Icon size={15} aria-hidden /> {t}</button>)}
        </div>

        <div className="card tw-mapcard">
          <div className="tw-ctl">
            <select value={near ? 'near' : 'mine'} onChange={e => pickScope(e.target.value)} aria-label="어디 이야기를 볼까요">
              <option value="near" disabled={pos === false}>{pos === false ? '내 위치 주변 (위치 꺼짐)' : '내 위치 주변'}</option>
              <option value="mine">내 장소 (즐겨찾기·알림)</option>
            </select>
            {near && (
              <select value={radius} onChange={e => pickRadius(Number(e.target.value))} aria-label="반경">
                {TOWN_RADII.map(r => <option key={r} value={r}>{formatDist(r)}</option>)}
              </select>
            )}
          </div>
          {near && kakao ? (
            <div className="tw-map">
              {!writing && <TownMap kakao={kakao} at={pos} radius={radius} pins={pins} spots={spots} picked={picked} onPick={setPicked} />}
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
              {pin && (
                <div className="tw-peek">
                  {pin.mode === 'subway' ? <TrainFront size={18} aria-hidden /> : <Bus size={18} aria-hidden />}
                  <div className="grow">
                    <b>{pinName(pin)}</b>
                    <div className="muted">걸어서 {walkMin(pin.dist)}분 · 제보 {pin.reports} · 이야기 {pin.posts}</div>
                  </div>
                  <button className="btn ghost" onClick={() => { setPick(pin.key); setPicked(null); }}>이야기</button>
                  <button className="btn ghost" onClick={() => arrivals(pin)}>도착 <ChevronRight size={14} aria-hidden /></button>
                </div>
              )}
            </div>
          ) : near && kakao === null ? <div className="tw-map skeleton" />
            : pos === false ? <p className="muted tw-off">위치를 켜면 내 주변 정류장·역과 동네 이야기를 지도로 볼 수 있어요.</p>
            : pos === null ? <div className="tw-map skeleton" /> : null}
        </div>

        <div className="tw-tiles">
          {TILES.map(([k, t, s, Icon]) => (
            <button key={k} className={`tw-tile ${k}`} aria-pressed={cat === k} onClick={() => setCat(cat === k ? 'all' : k)}>
              <span className="tw-ti"><Icon size={18} aria-hidden /></span><b>{t}</b><small>{s}</small>
            </button>
          ))}
        </div>
      </div>

      {pick && (
        <div className="tw-pick"><span className="grow"><b>{pickName}</b> 이야기만 보는 중</span>
          <button className="link-btn" onClick={() => setPick(null)} aria-label="전체 보기"><X size={16} aria-hidden /> 전체</button></div>
      )}
      {scope === 'mine' && places !== undefined && !places.length && !pick && (
        <div className="card">
          <p style={{ marginTop: 0, lineHeight: 1.6 }}>정류장이나 역을 <b>즐겨찾기</b>하거나 <b>알림</b>을 만들면, 그곳의 제보와 이야기가 여기 모여요.</p>
          <Link className="btn block" href="/">홈에서 정류장 고르기</Link>
        </div>
      )}
      {error && <p className="error">불러오지 못했어요. 잠시 후 다시 열어 주세요.</p>}
      {cat === 'lost' && (
        <div className="card cm-note">🔎 잃어버린 물건은 여기 글과 함께 <b>버스 회사·역 유실물센터</b>에도 알려 보세요. 노선과 시각을 적으면 찾기 쉬워요.</div>
      )}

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

      <button className="tw-fab" onClick={write}><PenLine size={18} aria-hidden /> 글쓰기</button>

      {writing && (
        <WriteSheet places={writePlaces} place={pick ?? pin?.key ?? null} category={CATEGORIES[cat] ? cat : undefined} kakao={kakao ?? false} me={pos || null}
          onClose={() => setWriting(false)} onSaved={id => { setWriting(false); router.push(`/town/${id}`); }} />
      )}
      {stop && <StationSheet station={stop} onClose={() => setStop(null)} />}
    </div>
  );
}
