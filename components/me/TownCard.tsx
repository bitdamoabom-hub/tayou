'use client';
// 내 정보 › 동네: my 닉네임 (set once, never changed), 내가 쓴 글·댓글, unblocking everyone I blocked, and the operator's flagged posts.
import { useState } from 'react';
import { PenLine, ShieldAlert, UserRoundX } from 'lucide-react';
import { useCommunityMe } from '@/lib/community-client.ts';
import SettingRow from './SettingRow.tsx';

export default function TownCard() {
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
    <section className="me-card me-list">
      {handle === null ? (
        <div className="me-handle">
          <span className="me-tx">
            <b>{me.handle ? <>닉네임 <em>{me.handle}</em></> : '닉네임 아직 없어요'}</b>
            <small>{me.handle ? '한 번 정한 닉네임은 바꿀 수 없어요' : '동네에 글·댓글을 쓸 때 보이는 이름이에요'}</small>
          </span>
          {!me.handle && <button className="link-btn me-link" onClick={() => setHandle('')}>정하기 ›</button>}
        </div>
      ) : (
        <div className="me-handle edit">
          <div className="cm-handle">
            <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder="닉네임 (2~12자)" aria-label="닉네임" />
            <button className="btn" onClick={save}>저장</button>
          </div>
          <small>한 번 정하면 바꿀 수 없어요.</small>
        </div>
      )}
      {me.banned && <p className="error me-ban">이용규칙 위반으로 글·댓글·제보를 쓸 수 없어요.</p>}
      <SettingRow icon={PenLine} tone="plain" title="내가 쓴 글·댓글" href="/town/mine" />
      {me.blocked.length > 0 && <SettingRow icon={UserRoundX} tone="plain" title={`차단 ${me.blocked.length}명 풀기`} onClick={unblock} />}
      {me.admin && <SettingRow icon={ShieldAlert} tone="plain" title="운영자 · 신고된 글 보기" href="/admin/community" />}
      {msg && <p className="muted me-msg" role="status">{msg}</p>}
    </section>
  );
}
