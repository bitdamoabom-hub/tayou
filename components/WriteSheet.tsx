'use client';
// ✏️ 글쓰기, 5 steps: kind → where (map pin, or one of 내 장소) → photos (2, optional) → title·text → preview and post.
// Map reports (SPOTS) need a map location; other kinds pick a place as before and may add one. Posted under my 닉네임.
// Spec: docs/superpowers/specs/2026-11-20-map-report-design.md (and 2026-11-19-community-plan.md §3).
import { useEffect, useState } from 'react';
import { CATEGORIES, kindLabel, POST_MAX, SPOTS, TITLE_MAX, type MyPlace } from '@/lib/community.ts';
import { useCommunityMe } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { shrinkPhoto } from '@/lib/photo-client.ts';
import type { LatLng } from '@/lib/geo.ts';
import Sheet from './Sheet.tsx';
import LocationPicker, { type Picked } from './LocationPicker.tsx';
import { CAT_ICON } from './PostList.tsx';
import { Bus, ChevronLeft, ChevronRight, Clock, ImagePlus, Info, Landmark, MapPin, MapPinned, Megaphone, PenLine, Send, ShieldCheck, TrainFront,
  UserRound, X } from 'lucide-react';

const PlaceIcon = ({ mode }: { mode: MyPlace['mode'] }) => (mode === 'bus' ? <Bus size={14} aria-hidden /> : mode === 'dong' ? <MapPin size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />);
// each step's hero title: [before, highlighted, after] and the line under it
const HERO: [string, string, string][] = [['무엇을 ', '올릴까요?', ''], ['', '어디', '예요?'], ['', '사진', '을 더해 볼까요?'],
  ['', '제목', '과 내용을 적어 주세요'], ['이렇게 ', '올라가요', '']];
const SUB = ['우리 동네에 소식을 전해 보세요', '', '한 장이면 상황이 훨씬 잘 전해져요', '제목 한 줄만 있어도 올릴 수 있어요', '올리기 전에 한 번 더 확인해 주세요'];
const MAX_PHOTOS = 2, MAX_BYTES = 600 * 1024;
const KIND_SUB: Record<string, string> = { parking: '단속 요청', hazard: '도로 위험', animal: '발견·보호', found: '주인 찾기',
  stop_issue: '시설 불편', question: '궁금해요', lost: '잃어버림', safety: '위험·사고', news: '지역 정보', food: '맛집 추천' };
type Shot = { blob: Blob; w: number; h: number; url: string };

/** board: 문의·건의 on 타유 운영 (places = [that board]) — starts at 사진, a 질문, no kind or location steps. */
type Props = { places: MyPlace[]; place?: string | null; category?: string; kakao?: any | false; me?: LatLng | null; board?: boolean;
  onClose: () => void; onSaved: (id: number) => void };

export default function WriteSheet({ places, place, category, kakao = false, me: myPos = null, board = false, onClose, onSaved }: Props) {
  const { me, reload } = useCommunityMe();
  const first = board ? 2 : 0; // the board skips 무엇을 and 어디예요
  const [step, setStep] = useState(first);
  const [key, setKey] = useState(place ?? places[0]?.key ?? '');
  const [cat, setCat] = useState(category && CATEGORIES[category] ? category : 'question');
  const [useMap, setUseMap] = useState(false); // a non-report kind with a map location too
  const [picked, setPicked] = useState<Picked | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [routeName, setRouteName] = useState('');
  const [happenedAt, setHappenedAt] = useState('');
  const [walkMin, setWalkMin] = useState('');
  const [handle, setHandle] = useState<string | null>(null); // non-null = editing my 닉네임
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spot = !!SPOTS[cat], withMap = spot || useMap;
  const p = places.find(x => x.key === key);
  // a map report lives under the 동네 it is in; without one (no Kakao), under the place picked below
  const where = spot ? (picked?.dong ? { key: picked.dong.key, name: picked.dong.name } : p ? { key: p.key, name: p.name } : null)
    : p ? { key: p.key, name: p.name } : null;

  useEffect(() => () => shots.forEach(s => URL.revokeObjectURL(s.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveHandle() {
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setError(d?.error ?? '닉네임을 정하지 못했어요.');
    setHandle(null); setError(null); reload();
  }

  async function addPhotos(files: FileList | null) {
    setError(null);
    for (const f of [...(files ?? [])].slice(0, MAX_PHOTOS - shots.length)) {
      const s = await shrinkPhoto(f).catch(() => null);
      if (!s) { setError('이 사진은 열 수 없어요.'); continue; }
      if (s.blob.size > MAX_BYTES) { setError('사진이 너무 커요.'); continue; }
      setShots(x => x.length < MAX_PHOTOS ? [...x, { ...s, url: URL.createObjectURL(s.blob) }] : x);
    }
  }
  function dropPhoto(i: number) {
    URL.revokeObjectURL(shots[i].url);
    setShots(x => x.filter((_, j) => j !== i));
  }

  function check(n: number): string | null { // what keeps step n from moving on
    if (n === 1) {
      if (withMap && !picked) return kakao ? '지도에서 위치를 맞춰 주세요.' : '현재 위치를 써 주세요.';
      if (!where) return spot ? '어느 동네·정류장 이야기인지 골라 주세요.' : '어디 이야기인지 골라 주세요.';
    }
    if (n === 3 && !title.trim()) return '제목을 적어 주세요.';
    return null;
  }
  function next() {
    const e = check(step);
    setError(e);
    if (!e) setStep(step + 1);
  }

  async function send() {
    if (!where) return setError('어디 이야기인지 골라 주세요.');
    setBusy(true); setError(null);
    const f = new FormData();
    f.set('data', JSON.stringify({ place: where.key, placeName: where.name, category: cat, title, body,
      at: withMap && picked ? picked.at : null, spot: withMap && picked ? picked.spot : null,
      routeName: routeName || null, happenedAt: happenedAt || null, walkMin: walkMin === '' ? null : Number(walkMin) }));
    shots.forEach((s, i) => { f.set(`photo${i}`, s.blob, `photo${i}.jpg`); f.set(`w${i}`, String(s.w)); f.set(`h${i}`, String(s.h)); });
    const r = await fetch('/api/community/posts', { method: 'POST', body: f }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('글은 로그인하고 쓸 수 있어요');
    const d = await r?.json().catch(() => null);
    if (r?.ok) { buzz(); reload(); return onSaved(d.id); }
    setError(d?.error ?? '올리지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  const area = places.find(x => x.mode === 'dong')?.name;
  const KindIcon = CAT_ICON[cat];
  const last = HERO.length - 1;
  const sub = step === 1 ? (withMap ? '지도를 움직여 핀을 정확한 곳에 맞춰 주세요' : '어느 곳 이야기인지 골라 주세요') : SUB[step];
  const kindTile = (k: string) => {
    const Icon = CAT_ICON[k];
    return (
      <button key={k} className="ws-kind" aria-pressed={cat === k} onClick={() => setCat(k)}>
        <span className={`ws-ic ${k}`}><Icon size={20} aria-hidden /></span>
        <b>{kindLabel(k)}</b><small>{KIND_SUB[k]}</small>
      </button>
    );
  };

  const placeChooser = (
    places.length ? (
      <div className="ws-chips">
        {places.map(x => <button key={x.key} className="ws-chip" aria-pressed={key === x.key} onClick={() => setKey(x.key)}><PlaceIcon mode={x.mode} /> {x.name}</button>)}
      </div>
    ) : <p className="ws-empty">위치를 켜거나 정류장·역을 즐겨찾기하면 여기서 고를 수 있어요.</p>
  );

  return (
    <Sheet label="글쓰기" full onClose={onClose}>
      <div className="ws-hero">
        {step === 0 ? area && <span className="ws-area"><MapPin size={13} aria-hidden /> {area}</span> : (
          <>
            <div className="ws-hero-top">
              <span className="ws-area"><span className={`ws-ic xs ${cat}`}><KindIcon size={11} aria-hidden /></span> {board ? '문의·건의 · 타유 운영' : kindLabel(cat)}</span>
              <span className="ws-step" aria-label={`${HERO.length - first}단계 중 ${step - first + 1}단계`}><b>{step - first + 1}</b>/{HERO.length - first}</span>
            </div>
            <div className="ws-prog" aria-hidden>{HERO.slice(first).map((_, i) => <i key={i} data-on={i + first <= step || undefined} />)}</div>
          </>
        )}
        <h2>{HERO[step][0]}<em>{HERO[step][1]}</em>{HERO[step][2]}</h2>
        <p>{sub}</p>
      </div>

      {step === 0 && (
        <>
          <div className="ws-card">
            <div className="ws-card-h"><Megaphone size={16} aria-hidden /> <b>지도에 제보하기</b><span className="ws-badge"><MapPin size={11} aria-hidden /> 지도에 핀으로 보여요</span></div>
            <div className="ws-grid">{Object.keys(SPOTS).map(kindTile)}</div>
            <div className="ws-card-h sub"><b>동네 이야기</b></div>
            <div className="ws-grid">{Object.keys(CATEGORIES).map(kindTile)}</div>
          </div>
          <button className="ws-free" onClick={() => { setCat('news'); setError(null); setStep(1); }}>
            <span className="ws-ic free"><PenLine size={18} aria-hidden /></span>
            <span className="grow"><b>자유로운 글쓰기</b><small>자유롭게 이야기를 나눠 보세요</small></span>
            <ChevronRight size={18} aria-hidden />
          </button>
        </>
      )}

      {step === 1 && (
        <>
          {withMap && (
            <section className="ws-card">
              <div className="ws-card-h"><MapPinned size={16} aria-hidden /> <b>지도에서 위치 맞추기</b></div>
              <LocationPicker kakao={kakao} start={picked?.at ?? myPos} onPick={setPicked} />
            </section>
          )}
          {(!spot || !kakao || (picked && !picked.dong)) && (
            <section className="ws-card">
              <div className="ws-card-h"><MapPin size={16} aria-hidden /> <b>{spot ? '어느 곳 이야기예요?' : '어디 이야기예요?'}</b></div>
              {placeChooser}
            </section>
          )}
          {!spot && (
            <button className="ws-free" onClick={() => { setUseMap(!useMap); setPicked(null); }}>
              <span className="ws-ic locate"><MapPinned size={18} aria-hidden /></span>
              <span className="grow">
                <b>{useMap ? '지도 위치 빼고 올리기' : '지도에 정확한 위치도 표시하기'}</b>
                <small>{useMap ? '장소만 골라서 올려요' : '핀으로 정확한 곳을 함께 보여 줘요'}</small>
              </span>
              {useMap ? <X size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
            </button>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <section className="ws-card">
            <div className="ws-card-h"><ImagePlus size={16} aria-hidden /> <b>사진 올리기</b><span className="ws-badge">{shots.length}/{MAX_PHOTOS}장</span></div>
            <div className="ws-photos">
              {shots.map((s, i) => (
                <div key={s.url} className="ws-shot">
                  <img src={s.url} alt={`사진 ${i + 1}`} />
                  <button onClick={() => dropPhoto(i)} aria-label={`사진 ${i + 1} 빼기`}><X size={14} aria-hidden /></button>
                </div>
              ))}
              {shots.length < MAX_PHOTOS && (
                <label className="ws-add"><span className="ws-ic photo"><ImagePlus size={18} aria-hidden /></span><b>사진 추가</b><small>선택</small>
                  <input type="file" accept="image/*" multiple hidden onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>
              )}
            </div>
          </section>
          <div className="ws-tip"><ShieldCheck size={16} aria-hidden />
            <p><b>사람 얼굴과 차량 번호판</b>이 보이지 않게 찍어 주세요. 사진의 촬영 위치 정보는 지워서 올려요.</p></div>
        </>
      )}

      {step === 3 && (
        <>
          {handle === null ? (
            <div className="ws-who">
              <span className="ws-av"><UserRound size={16} aria-hidden /></span>
              <span className="grow">{me?.handle ? <><b>{me.handle}</b> 이름으로 올라가요</> : '자동 이름으로 올라가요'}</span>
              {!me?.handle && <button className="link-btn" onClick={() => setHandle('')}>닉네임 정하기</button>}
            </div>
          ) : (
            <section className="ws-card">
              <div className="ws-card-h"><UserRound size={16} aria-hidden /> <b>닉네임 정하기</b><span className="ws-badge">한 번 정하면 못 바꿔요</span></div>
              <div className="cm-handle">
                <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder="닉네임 (2~12자)" aria-label="닉네임" />
                <button className="btn" onClick={saveHandle}>저장</button>
              </div>
            </section>
          )}
          <section className="ws-card">
            <div className="ws-field">
              <label htmlFor="cm-title"><span>제목</span><small>{title.length}/{TITLE_MAX}</small></label>
              <input id="cm-title" className="rp-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={TITLE_MAX}
                placeholder={board ? '예: 알림이 두 번 와요' : spot ? `예: ${SPOTS[cat].label} 있어요` : '한 줄로 적어 주세요'} />
            </div>
            {cat === 'lost' && (
              <div className="ws-field">
                <label><span>노선과 대략 시각<i>선택</i></span></label>
                <div className="cm-two">
                  <input className="rp-input" value={routeName} onChange={e => setRouteName(e.target.value)} maxLength={20} placeholder="노선·호선 (예: 2호선 내선)" aria-label="노선이나 호선" />
                  <input className="rp-input" type="time" value={happenedAt} onChange={e => setHappenedAt(e.target.value)} aria-label="대략 시각" />
                </div>
              </div>
            )}
            {cat === 'food' && (
              <div className="ws-field">
                <label htmlFor="cm-walk"><span>{p?.mode === 'dong' ? '걸어서 몇 분 거리예요?' : '정류장·역에서 걸어서 몇 분이에요?'}<i>선택</i></span></label>
                <input id="cm-walk" className="rp-input" inputMode="numeric" value={walkMin} onChange={e => setWalkMin(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="예: 2" />
              </div>
            )}
            <div className="ws-field">
              <label htmlFor="cm-body"><span>내용<i>선택</i></span><small>{body.length}/{POST_MAX}</small></label>
              <textarea id="cm-body" className="rp-input cm-text" value={body} onChange={e => setBody(e.target.value)} maxLength={POST_MAX}
                placeholder={board ? '어떤 화면에서 무엇이 불편했는지 적어 주세요. 누구나 볼 수 있으니 개인정보는 쓰지 마세요'
                  : spot ? '상황을 조금 더 알려 주세요' : '우리 동네에서 궁금한 것, 알려 주고 싶은 것을 적어 주세요'} />
            </div>
          </section>
          <div className="ws-tip"><Info size={16} aria-hidden />
            <p>전화번호·링크는 쓸 수 없어요. 신고가 3번 쌓이면 숨겨져요. <a href="/community-rules">이용규칙</a></p></div>
        </>
      )}

      {step === 4 && (
        <>
          <article className="ws-card ws-preview">
            <div className="ws-pv-kind"><span className={`ws-ic sm ${cat}`}><KindIcon size={13} aria-hidden /></span> <b>{kindLabel(cat)}</b> · {where?.name}</div>
            <h3>{title}</h3>
            {withMap && picked && <div className="ws-pv-spot"><MapPin size={13} aria-hidden /> {picked.spot}</div>}
            {body && <p>{body}</p>}
            {shots.length > 0 && <div className="ws-photos">{shots.map((s, i) => <div key={s.url} className="ws-shot"><img src={s.url} alt={`사진 ${i + 1}`} /></div>)}</div>}
          </article>
          {spot && (
            <div className="ws-tip"><Clock size={16} aria-hidden />
              <p>지도와 목록에서 <b>{SPOTS[cat].hours >= 48 ? `${SPOTS[cat].hours / 24}일` : `${SPOTS[cat].hours}시간`}</b> 동안 보여요.</p></div>
          )}
          {SPOTS[cat]?.official && (
            <div className="ws-tip warn"><Landmark size={16} aria-hidden />
              <p>여기 올린 글만으로는 처리되지 않아요. 치우거나 단속하려면 <a href="https://www.safetyreport.go.kr" target="_blank" rel="noopener noreferrer"><b>안전신문고</b></a>에도 신고해 주세요.</p></div>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        {step > first && <button className="btn ghost ws-back" onClick={() => { setError(null); setStep(step - 1); }} style={{ flex: 1 }}><ChevronLeft size={16} aria-hidden /> 이전</button>}
        {step < last
          ? <button className="btn ws-go" onClick={next} style={{ flex: 2 }}>
              {step === 0 && <Send size={16} aria-hidden />} {step === 2 && !shots.length ? '사진 없이 다음' : '다음 단계로'} <ChevronRight size={16} aria-hidden /></button>
          : <button className="btn ws-go" onClick={send} disabled={busy} style={{ flex: 2 }}><Send size={16} aria-hidden /> {busy ? '올리는 중…' : '올리기'}</button>}
      </div>
    </Sheet>
  );
}
