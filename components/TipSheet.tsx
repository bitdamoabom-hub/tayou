'use client';
// Hidden gem user tip submission sheet: search a restaurant to auto-fill address & coords (or type manually),
// write why it's special + what impressed you about the owner, and submit to /api/picks/tips.
import { useEffect, useState } from 'react';
import { MapPin, Search, Sparkles } from 'lucide-react';
import Sheet from './Sheet.tsx';
import { requestLogin } from '@/lib/fav-store.ts';
import { MAX_TIP_REASON_LEN } from '@/lib/food-tier.ts';
import type { Place } from '@/lib/attractions.ts';

export default function TipSheet({
  onSubmitted,
  onClose,
}: {
  onSubmitted?: () => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<Place[]>([]);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [signatureMenu, setSignatureMenu] = useState('');
  const [ownerPoint, setOwnerPoint] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setHits([]); return; }
    const c = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/places?q=${encodeURIComponent(q)}&lang=ko`, { signal: c.signal })
        .then(r => (r.ok ? r.json() : null))
        .then(d => setHits((d?.places ?? []).slice(0, 5)), () => {});
    }, 280);
    return () => { clearTimeout(id); c.abort(); };
  }, [search]);

  function pickPlace(p: Place) {
    setName(p.ko || p.name);
    setAddress(p.addr || '');
    setCoords({ lat: p.lat, lng: p.lng });
    setSearch('');
    setHits([]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/picks/tips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          address,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          reason,
          signatureMenu,
          ownerPoint,
        }),
      });
      if (r.status === 401) {
        requestLogin('숨은 맛집 제보는 로그인 후 접수할 수 있어요.');
        return;
      }
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        setErr(d?.error ?? '제보 접수에 실패했어요. 입력 내용을 확인해 주세요.');
        return;
      }
      setDone(true);
      onSubmitted?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet label="나만 아는 숨은 맛집 제보" onClose={onClose}>
      {done ? (
        <div className="tip-done">
          <div className="tip-done-ic"><Sparkles size={28} aria-hidden /></div>
          <h2>제보가 접수되었어요!</h2>
          <p className="muted">
            주인장이 직접 검토·취재한 뒤 공식 채택되면<br />
            <b>내 닉네임 제보 크레딧</b>과 함께 등재되고, 추천(+1)이 쌓일수록 내 미식가 티어도 올라가요!
          </p>
          <button type="button" className="btn block" onClick={onClose}>확인</button>
        </div>
      ) : (
        <form className="tip-form" onSubmit={submit}>
          <h2>나만 아는 숨은 맛집 제보</h2>
          <p className="muted tip-sub">채택되면 <b>내 닉네임 제보</b> 크레딧이 달리고, 사람들이 추천할 때마다 내 티어 점수가 올라가요.</p>

          <div className="tip-field">
            <label htmlFor="tip-search">가게 검색으로 자동 입력</label>
            <div className="tip-search">
              <Search size={16} aria-hidden />
              <input
                id="tip-search"
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="식당 이름으로 검색해 위치 자동 입력"
              />
            </div>
            {hits.length > 0 && (
              <ul className="tip-hits">
                {hits.map(p => (
                  <li key={p.id}>
                    <button type="button" onClick={() => pickPlace(p)}>
                      <MapPin size={14} aria-hidden />
                      <span className="grow"><b>{p.name}</b><small>{p.addr}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="tip-field">
            <label htmlFor="tip-name">가게 이름 *</label>
            <input id="tip-name" required maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="예: 남대문 할매칼국수" />
          </div>

          <div className="tip-field">
            <label htmlFor="tip-addr">위치 / 주소</label>
            <input id="tip-addr" maxLength={120} value={address} onChange={e => setAddress(e.target.value)} placeholder="예: 서울 중구 남대문시장길..." />
          </div>

          <div className="tip-field">
            <label htmlFor="tip-menu">대표 추천 메뉴 · 가격 (선택)</label>
            <input id="tip-menu" maxLength={80} value={signatureMenu} onChange={e => setSignatureMenu(e.target.value)} placeholder="예: 손칼국수 8,000원" />
          </div>

          <div className="tip-field">
            <label htmlFor="tip-owner">사장님의 인상 깊었던 점 / 장사 신념 (선택)</label>
            <input id="tip-owner" maxLength={160} value={ownerPoint} onChange={e => setOwnerPoint(e.target.value)} placeholder="예: 매일 새벽 직접 반찬을 만드시고 혼밥도 따뜻하게 챙겨주세요" />
          </div>

          <div className="tip-field">
            <label htmlFor="tip-reason">추천 이유 * (10자 이상)</label>
            <textarea
              id="tip-reason"
              required
              rows={3}
              minLength={10}
              maxLength={MAX_TIP_REASON_LEN}
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="가성비, 맛, 분위기 등 왜 나만 알고 싶은 찐맛집인지 편하게 적어주세요."
            />
          </div>

          {err && <p className="error">{err}</p>}
          <button type="submit" className="btn block" disabled={busy}>
            {busy ? '제보 접수 중…' : '숨은 맛집 제보하기'}
          </button>
        </form>
      )}
    </Sheet>
  );
}
