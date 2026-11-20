'use client';
// ✏️ 글쓰기: place (내 장소, the screen's place first) → category → text (500). 분실물 adds route and time, 맛집·카페 the walk.
// No photos. Posted under my 닉네임, never my Google name. Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3
import { useState } from 'react';
import { CATEGORIES, POST_MAX, type MyPlace } from '@/lib/community.ts';
import { useCommunityMe } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import Sheet from './Sheet.tsx';
import { Bus, MapPin, TrainFront } from 'lucide-react';

const PlaceIcon = ({ mode }: { mode: MyPlace['mode'] }) => (mode === 'bus' ? <Bus size={14} aria-hidden /> : mode === 'dong' ? <MapPin size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />);

type Props = { places: MyPlace[]; place?: string | null; category?: string; onClose: () => void; onSaved: (id: number) => void };

export default function WriteSheet({ places, place, category, onClose, onSaved }: Props) {
  const { me, reload } = useCommunityMe();
  const [key, setKey] = useState(place ?? places[0]?.key ?? '');
  const [cat, setCat] = useState(category && CATEGORIES[category] ? category : 'question');
  const [body, setBody] = useState('');
  const [routeName, setRouteName] = useState('');
  const [happenedAt, setHappenedAt] = useState('');
  const [walkMin, setWalkMin] = useState('');
  const [handle, setHandle] = useState<string | null>(null); // non-null = editing my 닉네임
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = places.find(x => x.key === key);

  async function saveHandle() {
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setError(d?.error ?? '닉네임을 정하지 못했어요.');
    setHandle(null); setError(null); reload();
  }

  async function send() {
    if (!p) return setError('어디 이야기인지 골라 주세요.');
    if (!body.trim()) return setError('내용을 적어 주세요.');
    setBusy(true); setError(null);
    const r = await fetch('/api/community/posts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ place: p.key, placeName: p.name, category: cat, body, routeName: routeName || null, happenedAt: happenedAt || null, walkMin: walkMin === '' ? null : Number(walkMin) }),
    }).catch(() => null);
    setBusy(false);
    if (r?.status === 401) return requestLogin('글은 로그인하고 쓸 수 있어요');
    const d = await r?.json().catch(() => null);
    if (r?.ok) { buzz(); reload(); return onSaved(d.id); }
    setError(d?.error ?? '올리지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  return (
    <Sheet label="글쓰기" full onClose={onClose}>
      <h2>글쓰기</h2>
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
        <label>어디 이야기예요?</label>
        {places.length ? (
          <div className="seg rp-targets">
            {places.map(x => <button key={x.key} aria-pressed={key === x.key} onClick={() => setKey(x.key)}><PlaceIcon mode={x.mode} /> {x.name}</button>)}
          </div>
        ) : <p className="muted">위치를 켜거나 정류장·역을 즐겨찾기하면 여기서 고를 수 있어요.</p>}
      </div>
      <div className="field">
        <label>무슨 이야기예요?</label>
        <div className="seg rp-targets">
          {Object.entries(CATEGORIES).map(([k, c]) => <button key={k} aria-pressed={cat === k} onClick={() => setCat(k)}>{c.label}</button>)}
        </div>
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
        <label htmlFor="cm-body">내용 ({body.length}/{POST_MAX})</label>
        <textarea id="cm-body" className="rp-input cm-text" value={body} onChange={e => setBody(e.target.value)} maxLength={POST_MAX}
          placeholder="우리 동네에서 궁금한 것, 알려 주고 싶은 것을 적어 주세요" />
      </div>
      <p className="muted" style={{ fontSize: 12 }}>사진은 올릴 수 없어요. 전화번호·링크는 쓸 수 없어요. 신고가 3번 쌓이면 숨겨져요. <a href="/community-rules">이용규칙</a></p>
      {error && <p className="error">{error}</p>}
      <div className="sheet-actions">
        <button className="btn ghost" onClick={onClose} style={{ flex: 1 }}>취소</button>
        <button className="btn" onClick={send} disabled={busy} style={{ flex: 2 }}>{busy ? '올리는 중…' : '올리기'}</button>
      </div>
    </Sheet>
  );
}
