'use client';
// 내 정보 › 동네: my 닉네임 (set once, never changed), 내가 쓴 글·댓글, unblocking everyone I blocked, and the operator's flagged posts.
import { useState } from 'react';
import { PenLine, ShieldAlert, UserRoundX } from 'lucide-react';
import { useCommunityMe } from '@/lib/community-client.ts';
import { useT } from '@/lib/i18n/client.tsx';
import ConfirmSheet from '../ConfirmSheet.tsx';
import SettingRow from './SettingRow.tsx';

export default function TownCard() {
  const t = useT();
  const { me, reload } = useCommunityMe();
  const [handle, setHandle] = useState<string | null>(null); // non-null = editing
  const [msg, setMsg] = useState<string | null>(null);
  const [asking, setAsking] = useState(false); // the 차단 풀기 confirm sheet
  if (!me) return null;

  async function save() {
    const r = await fetch('/api/community/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handle }) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setMsg(d?.error ?? t('me.town.handleFail'));
    setHandle(null); setMsg(t('me.town.handleDone')); reload();
  }
  async function unblock() {
    const r = await fetch('/api/community/blocks', { method: 'DELETE' }).catch(() => null);
    setMsg(r?.ok ? t('me.town.unblocked') : t('me.town.unblockFail')); setAsking(false); reload();
  }

  return (
    <section className="me-card me-list">
      {handle === null ? (
        <div className="me-handle">
          <span className="me-tx">
            <b>{me.handle ? <>{t('handle.input')} <em>{me.handle}</em></> : t('me.town.noHandle')}</b>
            <small>{me.handle ? t('me.town.handleFixed') : t('me.town.handleWhy')}</small>
          </span>
          {!me.handle && <button className="link-btn me-link" onClick={() => setHandle('')}>{t('me.town.set')}</button>}
        </div>
      ) : (
        <div className="me-handle edit">
          <div className="cm-handle">
            <input className="rp-input" value={handle} onChange={e => setHandle(e.target.value)} maxLength={12} placeholder={t('me.town.placeholder')} aria-label={t('handle.input')} />
            <button className="btn" onClick={save}>{t('me.town.save')}</button>
          </div>
          <small>{t('me.town.onceNote')}</small>
        </div>
      )}
      {me.banned && <p className="error me-ban">{t('me.town.banned')}</p>}
      <SettingRow icon={PenLine} tone="plain" title={t('me.town.mine')} href="/town/mine" />
      {me.blocked.length > 0 && <SettingRow icon={UserRoundX} tone="plain" title={t('me.town.unblock', { n: me.blocked.length })} onClick={() => setAsking(true)} />}
      {me.admin && <SettingRow icon={ShieldAlert} tone="plain" title={t('me.town.admin')} href="/admin/community" />}
      {msg && <p className="muted me-msg" role="status">{msg}</p>}
      {asking && <ConfirmSheet title={t('me.town.unblock', { n: me.blocked.length })} lead={t('me.town.unblockConfirm', { n: me.blocked.length })} icon={UserRoundX} onGo={unblock} onClose={() => setAsking(false)} />}
    </section>
  );
}
