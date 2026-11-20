'use client';
// 내 정보 › 동네: my 닉네임 (set once, never changed), 내가 쓴 글·댓글, and unblocking everyone I blocked.
import { useState } from 'react';
import Link from 'next/link';
import { useCommunityMe } from '@/lib/community-client.ts';

export default function CommunityCard() {
  const { me, reload } = useCommunityMe();
  const [handle, setHandle] = useState<string | null>(null); // non-null = editing
  const [msg, setMsg] = useState<string | null>(null);
  if (!me) return null;

  async function save() {
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setMsg(d?.error ?? '닉네임을 정하지 못했어요.');
    setHandle(null); setMsg('닉네임을 정했어요'); reload();
  }
  async function unblock() {
    if (!confirm(`차단한 ${me!.blocked.length}명을 모두 풀까요?`)) return;
    const r = await fetch('/api/community/blocks', { method: 'DELETE' }).catch(() => null);
    setMsg(r?.ok ? '차단을 모두 풀었어요' : '풀지 못했어요.'); reload();
  }

  return (
    <div className="field">
      <label>동네 (길 위 이야기)</label>
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        {handle === null ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="grow">닉네임 <b>{me.handle ?? '아직 없어요'}</b></span>
            {!me.handle && <button className="link-btn" onClick={() => setHandle('')}>정하기</button>}
          </div>
        ) : (
          <>
            <div className="cm-handle">
              <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder="닉네임 (2~12자)" aria-label="닉네임" />
              <button className="btn" onClick={save}>저장</button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>한 번 정하면 바꿀 수 없어요.</p>
          </>
        )}
        {me.banned && <p className="error" style={{ margin: 0 }}>이용규칙 위반으로 글·댓글·제보를 쓸 수 없어요.</p>}
        <div className="rp-acts">
          <Link className="btn ghost" href="/town/mine">내가 쓴 글·댓글</Link>
          {me.blocked.length > 0 && <button className="btn ghost" onClick={unblock}>차단 {me.blocked.length}명 풀기</button>}
        </div>
        {me.admin && <Link className="link-btn" href="/admin/community">운영자 · 신고된 글 보기 ›</Link>}
        {msg && <p className="muted" role="status" style={{ margin: 0 }}>{msg}</p>}
      </div>
    </div>
  );
}
