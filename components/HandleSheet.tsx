'use client';
// After the first Google sign-in: pick the 동네 닉네임 once (it can't be changed later), or skip for an auto one.
// App-wide, so people who were already signed in get asked too; closing it asks again on the next visit.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Sheet from './Sheet.tsx';
import { ONBOARDED_KEY } from './Onboarding.tsx';
import { loadMe } from '@/lib/alerts-client.ts';
import { loadCommunityMe } from '@/lib/community-client.ts';

const onboarded = () => { try { return localStorage.getItem(ONBOARDED_KEY) === '1'; } catch { return true; } };

export default function HandleSheet() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (onboarded()) loadMe().then(u => setOpen(!!u && !u.handle)); }, []);
  if (!open || path === '/login') return null;

  async function save(body: { handle: string } | { auto: true }) {
    setBusy(true); setError(null);
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(d?.error ?? '정하지 못했어요. 잠시 후 다시 시도해 주세요.');
    loadCommunityMe(true); // 내 정보 and 글쓰기 show the new name
    setOpen(false);
  }

  return (
    <Sheet label="닉네임 정하기" onClose={() => setOpen(false)}>
      <h2>닉네임을 정해 주세요</h2>
      <p className="muted">동네에 글·댓글을 쓸 때 보이는 이름이에요. 구글 이름은 보이지 않아요.<br /><b>한 번 정하면 바꿀 수 없어요.</b></p>
      <div className="field">
        <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12}
          placeholder="한글·영문·숫자 2~12자" aria-label="닉네임" autoComplete="off" />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn block" disabled={busy || handle.trim().length < 2} onClick={() => save({ handle })}>이 닉네임으로 정하기</button>
      <button className="btn ghost block" style={{ marginTop: 8 }} disabled={busy} onClick={() => save({ auto: true })}>건너뛰기 · 자동 이름 (예: 파란버스 4821)</button>
    </Sheet>
  );
}
