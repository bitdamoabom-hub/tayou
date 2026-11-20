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
import { Bus, ChevronRight, ImagePlus, MapPin, Megaphone, PenLine, Send, TrainFront, X } from 'lucide-react';

const PlaceIcon = ({ mode }: { mode: MyPlace['mode'] }) => (mode === 'bus' ? <Bus size={14} aria-hidden /> : mode === 'dong' ? <MapPin size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />);
const STEPS = ['무엇을 올릴까요?', '어디예요?', '사진 (선택)', '제목과 내용', '이렇게 올라가요'];
const MAX_PHOTOS = 2, MAX_BYTES = 600 * 1024;
const KIND_SUB: Record<string, string> = { parking: '단속 요청', hazard: '도로 위험', animal: '발견·보호', found: '주인 찾기',
  stop_issue: '시설 불편', question: '궁금해요', lost: '잃어버림', safety: '위험·사고', news: '지역 정보', food: '맛집 추천' };
type Shot = { blob: Blob; w: number; h: number; url: string };

type Props = { places: MyPlace[]; place?: string | null; category?: string; kakao?: any | false; me?: LatLng | null;
  onClose: () => void; onSaved: (id: number) => void };

export default function WriteSheet({ places, place, category, kakao = false, me: myPos = null, onClose, onSaved }: Props) {
  const { me, reload } = useCommunityMe();
  const [step, setStep] = useState(0);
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
      <div className="seg rp-targets">
        {places.map(x => <button key={x.key} aria-pressed={key === x.key} onClick={() => setKey(x.key)}><PlaceIcon mode={x.mode} /> {x.name}</button>)}
      </div>
    ) : <p className="muted">위치를 켜거나 정류장·역을 즐겨찾기하면 여기서 고를 수 있어요.</p>
  );

  return (
    <Sheet label="글쓰기" full onClose={onClose}>
      {step === 0 ? (
        <div className="ws-hero">
          {area && <span className="ws-area"><MapPin size={13} aria-hidden /> {area}</span>}
          <h2>무엇을 <em>올릴까요?</em></h2>
          <p>우리 동네에 소식을 전해 보세요</p>
        </div>
      ) : (
        <div className="ws-head">
          <h2>{STEPS[step]}</h2>
          <span className="muted">{step + 1}/{STEPS.length}</span>
        </div>
      )}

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
          {withMap && <LocationPicker kakao={kakao} start={picked?.at ?? myPos} onPick={setPicked} />}
          {spot && (!kakao || (picked && !picked.dong)) && <div className="field"><label>어느 곳 이야기예요?</label>{placeChooser}</div>}
          {!spot && (
            <>
              <div className="field"><label>어디 이야기예요?</label>{placeChooser}</div>
              <button className="link-btn" onClick={() => { setUseMap(!useMap); setPicked(null); }}>
                {useMap ? '지도 위치 빼고 올리기' : <><MapPin size={14} aria-hidden /> 지도에 정확한 위치도 표시하기</>}
              </button>
            </>
          )}
        </>
      )}

      {step === 2 && (
        <>
          <div className="ws-photos">
            {shots.map((s, i) => (
              <div key={s.url} className="ws-shot">
                <img src={s.url} alt={`사진 ${i + 1}`} />
                <button onClick={() => dropPhoto(i)} aria-label={`사진 ${i + 1} 빼기`}><X size={14} aria-hidden /></button>
              </div>
            ))}
            {shots.length < MAX_PHOTOS && (
              <label className="ws-add"><ImagePlus size={22} aria-hidden /><span>사진 추가</span>
                <input type="file" accept="image/*" multiple hidden onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>
            )}
          </div>
          <p className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>2장까지 올릴 수 있어요. <b>사람 얼굴과 차량 번호판</b>이 보이지 않게 찍어 주세요.
            사진의 촬영 위치 정보는 지워서 올려요.</p>
        </>
      )}

      {step === 3 && (
        <>
          {handle === null ? (
            <div className="muted" style={{ fontSize: 13 }}>
              {me?.handle ? <>닉네임 <b>{me.handle}</b>로 올라가요</> : <>
                닉네임을 정하지 않으면 자동 이름이 생겨요 · <button className="link-btn" style={{ padding: 0 }} onClick={() => setHandle('')}>지금 정하기</button></>}
            </div>
          ) : (
            <>
              <div className="cm-handle">
                <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder="닉네임 (2~12자)" aria-label="닉네임" />
                <button className="btn" onClick={saveHandle}>저장</button>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>한 번 정하면 바꿀 수 없어요.</p>
            </>
          )}
          <div className="field">
            <label htmlFor="cm-title">제목 ({title.length}/{TITLE_MAX})</label>
            <input id="cm-title" className="rp-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={TITLE_MAX}
              placeholder={spot ? `예: ${SPOTS[cat].label} 있어요` : '한 줄로 적어 주세요'} />
          </div>
          {cat === 'lost' && (
            <div className="field cm-two">
              <input className="rp-input" value={routeName} onChange={e => setRouteName(e.target.value)} maxLength={20} placeholder="노선·호선 (예: 2호선 내선)" aria-label="노선이나 호선" />
              <input className="rp-input" type="time" value={happenedAt} onChange={e => setHappenedAt(e.target.value)} aria-label="대략 시각" />
            </div>
          )}
          {cat === 'food' && (
            <div className="field">
              <label htmlFor="cm-walk">{p?.mode === 'dong' ? '걸어서 몇 분 거리예요? (선택)' : '정류장·역에서 걸어서 몇 분이에요? (선택)'}</label>
              <input id="cm-walk" className="rp-input" inputMode="numeric" value={walkMin} onChange={e => setWalkMin(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="예: 2" />
            </div>
          )}
          <div className="field">
            <label htmlFor="cm-body">내용 (선택, {body.length}/{POST_MAX})</label>
            <textarea id="cm-body" className="rp-input cm-text" value={body} onChange={e => setBody(e.target.value)} maxLength={POST_MAX}
              placeholder={spot ? '상황을 조금 더 알려 주세요' : '우리 동네에서 궁금한 것, 알려 주고 싶은 것을 적어 주세요'} />
          </div>
          <p className="muted" style={{ fontSize: 12 }}>전화번호·링크는 쓸 수 없어요. 신고가 3번 쌓이면 숨겨져요. <a href="/community-rules">이용규칙</a></p>
        </>
      )}

      {step === 4 && (
        <>
          <div className="card ws-preview">
            <div className="ws-pv-kind"><span className={`ws-ic sm ${cat}`}>{(() => { const I = CAT_ICON[cat]; return <I size={13} aria-hidden />; })()}</span> {kindLabel(cat)} · {where?.name}</div>
            <b>{title}</b>
            {withMap && picked && <div className="muted" style={{ fontSize: 13 }}><MapPin size={13} aria-hidden /> {picked.spot}</div>}
            {body && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{body}</p>}
            {shots.length > 0 && <div className="ws-photos">{shots.map((s, i) => <div key={s.url} className="ws-shot"><img src={s.url} alt={`사진 ${i + 1}`} /></div>)}</div>}
          </div>
          {spot && <p className="muted" style={{ fontSize: 13 }}>지도와 목록에서 {SPOTS[cat].hours >= 48 ? `${SPOTS[cat].hours / 24}일` : `${SPOTS[cat].hours}시간`} 동안 보여요.</p>}
          {SPOTS[cat]?.official && (
            <div className="card cm-note">📮 여기 올린 글만으로는 처리되지 않아요. 치우거나 단속하려면 <a href="https://www.safetyreport.go.kr" target="_blank" rel="noopener noreferrer"><b>안전신문고</b></a>에도 신고해 주세요.</div>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        {step > 0 && <button className="btn ghost" onClick={() => { setError(null); setStep(step - 1); }} style={{ flex: 1 }}>이전</button>}
        {step === 0 ? <button className="btn ws-go" onClick={next} style={{ flex: 1 }}><Send size={16} aria-hidden /> 다음 단계로 <ChevronRight size={16} aria-hidden /></button>
          : step < STEPS.length - 1
          ? <button className="btn" onClick={next} style={{ flex: 2 }}>다음</button>
          : <button className="btn" onClick={send} disabled={busy} style={{ flex: 2 }}>{busy ? '올리는 중…' : '올리기'}</button>}
      </div>
    </Sheet>
  );
}
